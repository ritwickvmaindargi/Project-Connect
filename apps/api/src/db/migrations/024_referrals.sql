-- Referrals from verified colleagues (23 Dec 2026, Ritwick). A member asks someone they follow, who has a verified
-- current job at the hiring company, to refer them for one open job. DECISIONS RF1-RF10.
CREATE TABLE referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  -- Where the referrer works: the hiring company, or for a listed job the company on Cohort with the employer's name.
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referrer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message text CHECK (char_length(message) <= 500),
  note text CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','withdrawn','expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  answered_at timestamptz,
  -- Listed jobs only: the requester's own record that the referral went in on the employer's side.
  marked_referred_at timestamptz,
  CHECK (requester_id <> referrer_id)
);
-- One open or accepted referral per person and job.
CREATE UNIQUE INDEX referrals_one_live ON referrals (job_id, requester_id) WHERE status IN ('pending','accepted');
CREATE INDEX ON referrals (referrer_id, status);
CREATE INDEX ON referrals (requester_id, created_at DESC);
CREATE INDEX ON referrals (expires_at) WHERE status = 'pending';

ALTER TABLE applications ADD COLUMN referral_id uuid REFERENCES referrals(id) ON DELETE SET NULL;
