-- Find candidates (19 Dec 2026, Ritwick): Owners, Admins and Recruiters of a verified company search people who are
-- Open to work (by region, position, certification and experience level) and invite them for an interview.
CREATE TABLE interview_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
  message text NOT NULL CHECK (char_length(message) <= 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','withdrawn')),
  reply text CHECK (char_length(reply) <= 500),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz
);
CREATE INDEX ON interview_invites (candidate_id, created_at DESC);
CREATE INDEX ON interview_invites (company_id, created_at DESC);
CREATE INDEX ON interview_invites (invited_by, created_at DESC);
-- At most one open invite per company and person (an expired one no longer counts: see modules/talent.ts).
CREATE INDEX ON interview_invites (company_id, candidate_id, status);
