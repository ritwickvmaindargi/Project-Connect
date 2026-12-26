import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LIMITS, MessageListSchema, MessageSendSchema } from "@connect/shared";
import { requireUser, requireVerified } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { badRequest, forbidden, notFound, tooMany } from "../lib/errors.js";
import { findBadLanguage } from "../lib/textfilter.js";
import type { Db } from "../db/index.js";
import { doc, parse } from "../lib/validate.js";

/**
 * Direct messages (17 Dec 2026, Ritwick; overrides the BRD's "no DMs").
 * One-to-one text chats between two people who follow each other. Rules (guesses DM1-DM8 in DECISIONS.md):
 *  - A new message can be sent only while both people follow each other and neither has blocked the other.
 *    Earlier messages stay readable after an unfollow; the chat reopens if they follow each other again.
 *  - A block hides the chat from both people.
 *  - Text only, up to LIMITS.messageMax characters; the bad-language filter applies. Phone numbers and
 *    email addresses are allowed, because a chat is private.
 *  - No notification or email per message: the top bar shows how many chats have unread messages.
 */
const tags = ["messages"];
const UserParam = z.object({ userId: z.string().uuid() });

/** Pair key: conversations store the smaller id first. */
const pair = (x: string, y: string) => (x < y ? [x, y] : [y, x]) as [string, string];

/** Why `me` can or cannot send a new message to `other` right now. null means they can. */
export async function messageBlocker(db: Db, me: string, other: string): Promise<string | null> {
  const [r] = await db`
    SELECT u.status, u.platform_role,
      EXISTS (SELECT 1 FROM follows WHERE follower_user_id = ${me} AND target_type = 'user' AND target_id = ${other}) AS i_follow,
      EXISTS (SELECT 1 FROM follows WHERE follower_user_id = ${other} AND target_type = 'user' AND target_id = ${me}) AS they_follow,
      EXISTS (SELECT 1 FROM blocks WHERE blocked_type = 'user' AND kind = 'block'
              AND ((blocker_user_id = ${me} AND blocked_id = ${other}) OR (blocker_user_id = ${other} AND blocked_id = ${me}))) AS blocked
    FROM users u WHERE u.id = ${other}`;
  if (!r || r.platform_role !== "user" || r.blocked) return "unavailable";
  if (r.status !== "active") return "unavailable";
  if (!r.i_follow || !r.they_follow) return "not_mutual";
  return null;
}
const BLOCKER_TEXT: Record<string, string> = {
  not_mutual: "You can message someone only when you both follow each other.",
  unavailable: "You can't message this person.",
};

/** Number of chats with at least one unread message from the other person (shown in the top bar). */
export async function unreadChats(db: Db, me: string): Promise<number> {
  const [r] = await db<{ n: number }[]>`
    SELECT count(*)::int AS n FROM conversations c
    WHERE (c.user_a = ${me} OR c.user_b = ${me})
      AND NOT ${hiddenByBlock(db, me)}
      AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.sender_id <> ${me} AND m.status = 'active'
                  AND m.created_at > coalesce(CASE WHEN c.user_a = ${me} THEN c.a_read_at ELSE c.b_read_at END, '-infinity'))`;
  return r.n;
}

/** SQL fragment: true when a block (either way) sits between `me` and the other person in conversation `c`. */
function hiddenByBlock(db: Db, me: string) {
  return db`EXISTS (SELECT 1 FROM blocks b WHERE b.blocked_type = 'user' AND b.kind = 'block'
    AND ((b.blocker_user_id = ${me} AND b.blocked_id = CASE WHEN c.user_a = ${me} THEN c.user_b ELSE c.user_a END)
      OR (b.blocked_id = ${me} AND b.blocker_user_id = CASE WHEN c.user_a = ${me} THEN c.user_b ELSE c.user_a END)))`;
}

const shapeMessage = (m: any, me: string) => ({ id: m.id, mine: m.sender_id === me, body: m.body, createdAt: m.created_at });

export default async function messageRoutes(app: FastifyInstance) {
  const db = app.db;

  async function person(id: string) {
    const [p] = await db`SELECT p.user_id AS id, p.name, p.headline, p.avatar_url FROM employee_profiles p JOIN users u ON u.id = p.user_id
                         WHERE p.user_id = ${id} AND u.platform_role = 'user'`;
    return p ? { id: p.id as string, name: p.name as string, headline: p.headline as string | null, avatarUrl: p.avatar_url as string | null } : null;
  }

  app.get("/messages", { schema: doc({ tags, summary: "My chats, most recent first, with unread counts" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`
      SELECT c.id, c.last_message_at, o.user_id AS other_id, o.name, o.headline, o.avatar_url, ou.status AS other_status, ou.platform_role AS other_role,
        last.body AS last_body, last.sender_id AS last_sender,
        (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.sender_id <> ${u.id} AND m.status = 'active'
           AND m.created_at > coalesce(CASE WHEN c.user_a = ${u.id} THEN c.a_read_at ELSE c.b_read_at END, '-infinity')) AS unread,
        EXISTS (SELECT 1 FROM follows WHERE follower_user_id = ${u.id} AND target_type = 'user' AND target_id = o.user_id)
          AND EXISTS (SELECT 1 FROM follows WHERE follower_user_id = o.user_id AND target_type = 'user' AND target_id = ${u.id}) AS mutual
      FROM conversations c
      JOIN employee_profiles o ON o.user_id = CASE WHEN c.user_a = ${u.id} THEN c.user_b ELSE c.user_a END
      JOIN users ou ON ou.id = o.user_id
      LEFT JOIN LATERAL (SELECT body, sender_id FROM messages m WHERE m.conversation_id = c.id AND m.status = 'active' ORDER BY m.created_at DESC LIMIT 1) last ON true
      WHERE (c.user_a = ${u.id} OR c.user_b = ${u.id}) AND NOT ${hiddenByBlock(db, u.id)} AND last.body IS NOT NULL
      ORDER BY c.last_message_at DESC LIMIT 200`;
    return rows.map((r) => ({
      id: r.id, lastMessageAt: r.last_message_at, unread: r.unread,
      other: { id: r.other_id, name: r.name, headline: r.headline, avatarUrl: r.avatar_url },
      lastMessage: { body: (r.last_body as string).slice(0, 140), mine: r.last_sender === u.id },
      canMessage: r.mutual && r.other_status === "active" && r.other_role === "user",
    }));
  });

  app.get("/messages/unread", { schema: doc({ tags, summary: "How many chats have unread messages" }) }, async (req) => {
    const u = requireUser(req);
    return { chats: await unreadChats(db, u.id) };
  });

  app.get("/messages/contacts", { schema: doc({ tags, summary: "People I can start a chat with (we follow each other)" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`
      SELECT p.user_id AS id, p.name, p.headline, p.avatar_url FROM follows f
      JOIN follows back ON back.follower_user_id = f.target_id AND back.target_type = 'user' AND back.target_id = ${u.id}
      JOIN employee_profiles p ON p.user_id = f.target_id JOIN users x ON x.id = p.user_id
      WHERE f.follower_user_id = ${u.id} AND f.target_type = 'user' AND x.status = 'active' AND x.platform_role = 'user'
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocked_type = 'user' AND b.kind = 'block'
          AND ((b.blocker_user_id = ${u.id} AND b.blocked_id = p.user_id) OR (b.blocker_user_id = p.user_id AND b.blocked_id = ${u.id})))
      ORDER BY p.name LIMIT 500`;
    return rows.map((r) => ({ id: r.id, name: r.name, headline: r.headline, avatarUrl: r.avatar_url }));
  });

  app.get("/messages/with/:userId", { schema: doc({ tags, summary: "My chat with one person (newest 50, older with ?before=); marks it read", query: MessageListSchema }) }, async (req) => {
    const u = requireUser(req);
    const { userId } = parse(UserParam, req.params);
    const q = parse(MessageListSchema, req.query);
    if (userId === u.id) throw badRequest("You cannot message yourself");
    const other = await person(userId);
    if (!other) throw notFound("Person");
    const blocker = await messageBlocker(db, u.id, userId);
    const [a, b] = pair(u.id, userId);
    const [c] = await db`SELECT * FROM conversations WHERE user_a = ${a} AND user_b = ${b}`;
    // A block hides the chat completely, including its history.
    const hidden = blocker === "unavailable" && (await db`SELECT 1 FROM blocks WHERE blocked_type = 'user' AND kind = 'block'
      AND ((blocker_user_id = ${u.id} AND blocked_id = ${userId}) OR (blocker_user_id = ${userId} AND blocked_id = ${u.id}))`).length > 0;
    let messages: ReturnType<typeof shapeMessage>[] = [];
    let hasMore = false;
    if (c && !hidden) {
      const rows = await db`SELECT id, sender_id, body, created_at FROM messages WHERE conversation_id = ${c.id} AND status = 'active'
        ${q.before ? db`AND created_at < ${q.before}` : db``} ORDER BY created_at DESC LIMIT 51`;
      hasMore = rows.length > 50;
      messages = rows.slice(0, 50).reverse().map((m) => shapeMessage(m, u.id));
      if (!q.before) await (a === u.id ? db`UPDATE conversations SET a_read_at = now() WHERE id = ${c.id}` : db`UPDATE conversations SET b_read_at = now() WHERE id = ${c.id}`);
    }
    // Read receipts are not shown (guess DM6), so only the reader's own read time is stored.
    return { other, canMessage: !blocker, reason: blocker ? BLOCKER_TEXT[blocker] : null, messages, hasMore };
  });

  app.post("/messages/with/:userId", {
    schema: doc({ tags, summary: "Send a message to someone I follow who follows me back", body: MessageSendSchema }),
    config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
  }, async (req, reply) => {
    const u = requireVerified(req);
    const { userId } = parse(UserParam, req.params);
    const b = parse(MessageSendSchema, req.body);
    if (userId === u.id) throw badRequest("You cannot message yourself");
    if (!(await person(userId))) throw notFound("Person");
    const blocker = await messageBlocker(db, u.id, userId);
    if (blocker) throw forbidden(BLOCKER_TEXT[blocker]);
    if (findBadLanguage(b.body)) {
      // The text itself is private, so only the rule is logged.
      await audit(db, u.id, "content.filtered", "user", u.id, null, { rule: "bad_language", kind: "message" });
      const msg = "Please remove the offensive language. Keep messages professional and respectful.";
      throw badRequest(msg, [{ field: "body", message: msg }]);
    }
    const [{ n }] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM messages WHERE sender_id = ${u.id} AND created_at > now() - interval '1 hour'`;
    if (n >= LIMITS.messagesPerHour) throw tooMany(`You can send up to ${LIMITS.messagesPerHour} messages an hour. Please wait a little.`);
    const [a, bb] = pair(u.id, userId);
    const m = await db.begin(async (tx) => {
      const senderIsA = a === u.id;
      const [c] = await tx`INSERT INTO conversations (user_a, user_b, a_read_at, b_read_at)
        VALUES (${a}, ${bb}, ${senderIsA ? new Date() : null}, ${senderIsA ? null : new Date()})
        ON CONFLICT (user_a, user_b) DO UPDATE SET last_message_at = now(),
          a_read_at = CASE WHEN ${senderIsA} THEN now() ELSE conversations.a_read_at END,
          b_read_at = CASE WHEN ${senderIsA} THEN conversations.b_read_at ELSE now() END
        RETURNING id`;
      const [row] = await tx`INSERT INTO messages (conversation_id, sender_id, body) VALUES (${c.id}, ${u.id}, ${b.body}) RETURNING id, sender_id, body, created_at`;
      return row;
    });
    reply.code(201);
    return shapeMessage(m, u.id);
  });
}
