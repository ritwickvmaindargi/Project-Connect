-- Invite a friend (21 Dec 2026, Ritwick). Each person member has one personal link they can share anywhere
-- (copy, WhatsApp, LinkedIn, email from their own mail app). The demo sends no email, so the platform never mails invites.
CREATE TABLE invite_links (
  code text PRIMARY KEY CHECK (char_length(code) BETWEEN 6 AND 40),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
-- One live link per member; turning a link off and making a new one keeps the old row so its joins stay counted.
CREATE UNIQUE INDEX invite_links_one_live ON invite_links (user_id) WHERE revoked_at IS NULL;

-- Who brought a member in, and through which link.
ALTER TABLE users ADD COLUMN invited_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN invite_code text REFERENCES invite_links(code) ON DELETE SET NULL;
CREATE INDEX ON users (invited_by) WHERE invited_by IS NOT NULL;
