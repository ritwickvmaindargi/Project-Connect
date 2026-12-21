-- Real jobs pulled in from employers' public career boards (21 Dec 2026, Ritwick chose "company career boards").
-- Each source is one employer's board on a hiring tool that publishes open jobs as public JSON
-- (Greenhouse, Lever, Ashby, SmartRecruiters). A daily import adds new India jobs as "Listed by Cohort" jobs,
-- keeps them open while the employer lists them, and closes them when the employer takes them down. DECISIONS JI1-JI9.
CREATE TABLE job_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ats text NOT NULL CHECK (ats IN ('greenhouse','lever','ashby','smartrecruiters')),
  board text NOT NULL CHECK (board ~ '^[A-Za-z0-9._-]{1,100}$'),
  employer_name text NOT NULL CHECK (char_length(employer_name) BETWEEN 2 AND 160),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_run_at timestamptz,
  last_ok boolean,
  last_error text,
  last_seen int,      -- India jobs with a matching role on the board at the last run
  last_added int,
  last_closed int,
  last_skipped int,   -- India jobs left out because no role on Cohort matched the title
  UNIQUE (ats, board)
);

ALTER TABLE jobs ADD COLUMN source_id uuid REFERENCES job_sources(id) ON DELETE SET NULL;
ALTER TABLE jobs ADD COLUMN external_id text;
-- Set when the import closed the job because the employer took it down; it reopens if the job comes back.
ALTER TABLE jobs ADD COLUMN source_gone_at timestamptz;
CREATE UNIQUE INDEX jobs_source_external ON jobs (source_id, external_id) WHERE source_id IS NOT NULL;

-- Starter list (checked 21 Dec 2026: each board had open jobs in India that day). Admins add or remove boards in the console.
INSERT INTO job_sources (ats, board, employer_name) VALUES
  ('greenhouse', 'razorpaysoftwareprivatelimited', 'Razorpay'),
  ('greenhouse', 'groww', 'Groww'),
  ('greenhouse', 'inmobi', 'InMobi'),
  ('greenhouse', 'druva', 'Druva'),
  ('greenhouse', 'hackerrank', 'HackerRank'),
  ('greenhouse', 'mongodb', 'MongoDB'),
  ('greenhouse', 'okta', 'Okta'),
  ('greenhouse', 'databricks', 'Databricks'),
  ('greenhouse', 'stripe', 'Stripe'),
  ('greenhouse', 'rubrik', 'Rubrik'),
  ('greenhouse', 'gitlab', 'GitLab'),
  ('greenhouse', 'elastic', 'Elastic'),
  ('greenhouse', 'twilio', 'Twilio'),
  ('lever', 'paytm', 'Paytm'),
  ('lever', 'meesho', 'Meesho'),
  ('lever', 'cred', 'CRED'),
  ('lever', 'mindtickle', 'Mindtickle'),
  ('ashby', 'atlan', 'Atlan'),
  ('smartrecruiters', 'Swiggy', 'Swiggy'),
  ('smartrecruiters', 'Freshworks', 'Freshworks');
