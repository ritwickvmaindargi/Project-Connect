/**
 * Automated text filters for posts and comments (MOD-02, MOD-04), tuned for an Indian English audience.
 *
 * Two checks run on every diary, comment, achievement note, team-photo caption and company blog:
 *  1. Bad language: English swear words and slurs, plus common Hindi/Hinglish abuse written in Latin letters.
 *     Catches simple disguises: capitals, leetspeak (f0ck, $hit), stretched letters (fuuuck), spaced or dotted
 *     letters (f u c k, f.u.c.k) and masks (f**k).
 *  2. Spam: phone numbers and contact solicitation, money-making and fake-job lures, shouting, and walls of
 *     repeated characters or words. Weak signals add up; one alone is not enough to block (so a post that
 *     warns others about a "registration fee" scam still goes through).
 *
 * A hit blocks the post with a message telling the author what to change. Nothing is held silently.
 * Duplicate checks (same text posted again) need the database and live in posts.ts.
 */

export type FilterKind = "diary" | "comment" | "achievement" | "caption" | "blog";
export interface FilterHit { rule: "bad_language" | "contact" | "spam" | "shouting" | "repetition"; message: string }

// ---- Bad language -------------------------------------------------------------------------------

/** Matched anywhere inside a word: these stems don't occur inside ordinary English words or common names. */
const STEMS = [
  "fuck", "fuk", "fck", "motherf", "nigger", "nigga", "faggot", "bullshit", "dipshit", "jackass", "dickhead",
  "asshole", "arsehole", "wanker", "bitch",
  // Hindi / Hinglish, in the usual Latin spellings
  "chutiy", "chootiy", "chutiy", "bhenchod", "behenchod", "bhanchod", "benchod", "madarchod", "maderchod", "madharchod",
  "bhosd", "bhosad", "gaand", "lavd", "jhaat", "jhatu", "haramzad", "haramkhor", "chodu", "chudai",
];
/** Matched only as a whole word (these exact spellings), because they also appear inside normal words
 *  (class, Dickens, Scunthorpe, grandiose) or have harmless meanings in other contexts. */
const WORDS = [
  "cunt", "cunts", "shit", "shits", "shitty", "shite", "ass", "asses", "arse", "dick", "dicks", "cock", "cocks", "pussy", "pussies",
  "whore", "whores", "slut", "sluts", "bastard", "bastards", "twat", "retard", "retards", "retarded", "tranny", "porn", "stfu",
  // Hindi / Hinglish
  "lund", "lauda", "lavda", "lodu", "gandu", "randi", "randwa", "harami", "chut", "bsdk", "kutiya",
];
const WORD_SET = new Set(WORDS);

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "i" };

/** Lower case with accents removed; keeps * (masks) and leetspeak characters for wordIsBad. */
const normalise = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Leetspeak undone, only for words with at least two real letters, so "A55" (a phone model) stays as it is. */
const unleet = (w: string) => ((w.match(/[a-z]/g)?.length ?? 0) >= 2 ? [...w].map((c) => LEET[c] ?? c).join("") : w);
/** Collapse runs of 3+ identical letters to two and to one: "fuuuuck" -> "fuuck", "fuck". */
const squeezes = (w: string) => [...new Set([w, w.replace(/(.)\1{2,}/g, "$1$1"), w.replace(/(.)\1+/g, "$1")])];

function wordIsBad(raw: string): boolean {
  const plain = raw.replace(/[^a-z*]/g, "");
  const leet = unleet(raw).replace(/[^a-z*]/g, "");
  return wordIsBadForm(plain) || (leet !== plain && wordIsBadForm(leet));
}
function wordIsBadForm(w: string): boolean {
  if (w.length < 2) return false;
  for (const v of squeezes(w)) {
    if (WORD_SET.has(v)) return true;
    if (STEMS.some((s) => v.includes(s))) return true;
  }
  // Masked words: f**k, sh*t. Needs at least two real letters.
  if (w.includes("*") && w.replace(/\*/g, "").length >= 2) {
    const fits = (part: string, x: string) => [...x].every((ch, i) => part[i] === "*" || part[i] === ch);
    if ([...WORD_SET].some((x) => x.length === w.length && fits(w, x))) return true;
    // A masked stem anywhere in the word: f**king, motherf***er. The stretch must hide at least one letter.
    return STEMS.some((x) => {
      for (let i = 0; i + x.length <= w.length; i++) {
        const part = w.slice(i, i + x.length);
        if (part.includes("*") && part.replace(/\*/g, "").length >= 1 && fits(part, x)) return true;
      }
      return false;
    });
  }
  return false;
}

export function findBadLanguage(text: string): string | null {
  const norm = normalise(text);
  const words = norm.split(/[^a-z0-9*@$!|]+/).filter(Boolean);
  for (const w of words) if (wordIsBad(w)) return w;
  // Spaced or dotted letters: "f u c k", "f.u.c.k", "b-i-t-c-h". Join runs of single letters.
  const singles = norm.match(/(?:\b[a-z*]\b[\s.\-_,]*){3,}/g) ?? [];
  for (const run of singles) {
    const joined = run.replace(/[^a-z*]/g, "");
    if (wordIsBad(joined)) return joined;
  }
  return null;
}

// ---- Spam ------------------------------------------------------------------------------------

/** Indian mobile numbers (+91 / 0 optional, 10 digits starting 6-9, any spacing) and other long digit runs. */
const PHONE = /(?<![\d+])(?:\+?91[\s.-]*|0)?[6-9](?:[\s.-]*\d){9}(?!\d)/;
const EMAIL = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i;
const CONTACT_ASK = /\b(?:whats\s?app|watsapp|whatsap|telegram|wa\.me|t\.me)\b|\b(?:dm|inbox|ping|call|text|message)\s+(?:me|us)\b|\bcontact\s+(?:me|us)\s+(?:on|at|@)\b/i;

/** Weak signals, each worth 1 point; strong ones 2. Blocking needs 3. */
const LURES: { re: RegExp; pts: number }[] = [
  // "earn ₹50,000 per month", "earn 5k daily", "income of Rs 2000/day"
  { re: /\b(?:earn|earning|income|make|making|profit)\b[^.\n]{0,40}(?:₹|rs\.?|inr|rupees|\$|usd)?\s?\d[\d,.]*\s?(?:k|lakh|lakhs|lac|l|cr|crore)?\b[^.\n]{0,25}\b(?:per|a|\/|every|daily|weekly|monthly)\s?(?:day|week|month|hour|daily|weekly|monthly)?\b/i, pts: 2 },
  { re: /\b(?:work|job|earn)s?\s+from\s+home\b/i, pts: 1 },
  { re: /\bpart[\s-]?time\s+(?:job|work|income)\b/i, pts: 1 },
  { re: /\b(?:registration|joining|processing|security|training)\s+(?:fee|fees|charge|charges|amount)\b/i, pts: 1 },
  { re: /\b(?:100\s?%|guaranteed?|assured)\s+(?:job|placement|placements|returns?|income|profit|selection)\b|\bjob\s+guarantee\b|\bplacement\s+guarantee\b/i, pts: 2 },
  { re: /\b(?:double|triple)\s+(?:your|ur)\s+(?:money|investment)\b|\b(?:crypto|forex|trading|stock)\s+(?:signals?|tips|calls)\b/i, pts: 2 },
  { re: /\b(?:click|tap)\s+(?:here|the\s+link|link\s+in\s+bio)\b|\blink\s+in\s+(?:bio|profile)\b/i, pts: 2 },
  { re: /\b(?:limited\s+(?:seats|offer|time|slots)|hurry\s+up|act\s+now|don'?t\s+miss|apply\s+fast|first\s+come\s+first\s+serve)\b/i, pts: 1 },
  { re: /\b(?:you\s+(?:have\s+)?won|lottery|lucky\s+draw|free\s+(?:recharge|gift|iphone|money)|cash\s?back\s+offer|kbc)\b/i, pts: 2 },
  { re: /\b(?:no\s+(?:experience|interview|qualification)\s+(?:needed|required))\b/i, pts: 1 },
  { re: /\b(?:loan|loans)\s+(?:available|approved|without)\b|\binstant\s+loan\b/i, pts: 1 },
  { re: /\bfollow\s+(?:me|for\s+follow|back)\b|\bf4f\b|\bfollow\s*4\s*follow\b/i, pts: 2 },
];

const EMOJI = /\p{Extended_Pictographic}/gu;

function spamSignals(text: string, kind: FilterKind) {
  let score = 0;
  for (const l of LURES) if (l.re.test(text)) score += l.pts;
  if (CONTACT_ASK.test(text)) score += 2;
  const emojis = text.match(EMOJI)?.length ?? 0;
  if (kind !== "blog" && emojis >= 10) score += 1;
  if ((text.match(/#\w+/g)?.length ?? 0) >= 8) score += 1;
  if (/[!?]{4,}/.test(text)) score += 1;
  return score;
}

export function findSpam(text: string, kind: FilterKind): FilterHit | null {
  // Contact details: no phone numbers anywhere public; no email addresses outside company blogs.
  if (PHONE.test(text.replace(/\b(?:19|20)\d{2}\s*[-–]\s*(?:19|20)\d{2}\b/g, ""))) {
    return { rule: "contact", message: "Please remove the phone number. Posts and comments are public; people can reach you through your profile." };
  }
  if (kind !== "blog" && EMAIL.test(text)) {
    return { rule: "contact", message: "Please remove the email address. Posts and comments are public; people can reach you through your profile." };
  }
  // Walls of one character ("!!!!!!!!!!", "hiiiiiiiiiiii") or one word repeated.
  if (/([^\s\-=_*.#~])\1{9,}/u.test(text)) return { rule: "repetition", message: "Please don't repeat the same character over and over." };
  const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  if (words.length >= 8) {
    const counts = new Map<string, number>();
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    const top = Math.max(...counts.values());
    const [topWord] = [...counts.entries()].find(([, n]) => n === top)!;
    if (top / words.length > 0.5 && topWord.length > 1) return { rule: "repetition", message: "Please don't repeat the same word over and over." };
  }
  // Shouting: long text that is almost all capitals.
  const letters = text.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 40 && (letters.match(/[A-Z]/g)?.length ?? 0) / letters.length >= 0.85) {
    return { rule: "shouting", message: "Please don't write in all capital letters." };
  }
  if (spamSignals(text, kind) >= 3) {
    return { rule: "spam", message: "This looks like promotional or spam content, so it can't be posted. Posts here are for sharing work experience." };
  }
  return null;
}

/** Runs every check; returns the first problem, or null if the text is fine. */
export function checkText(text: string | null | undefined, kind: FilterKind): FilterHit | null {
  if (!text || !text.trim()) return null;
  // Blogs: drop Markdown link targets and image URLs before checking, so a URL can't trip the filters.
  const t = kind === "blog" ? text.replace(/\]\([^)]*\)/g, "]").replace(/https?:\/\/\S+/g, " ") : text;
  if (findBadLanguage(t)) return { rule: "bad_language", message: "Please remove the offensive language. Keep posts professional and respectful." };
  return findSpam(t, kind);
}

/** Text compared for duplicates: lower case, letters and digits only, single spaces. */
export const dupKey = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
