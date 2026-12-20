-- Jobs listed by the platform itself ("Listed by Connect"), 20 Dec 2026.
-- Platform admins list jobs from other employers under one platform company row; people apply on the
-- employer's own site. Salary and visa fields are optional for these jobs (Ritwick, 20 Dec).
ALTER TABLE companies ADD COLUMN is_platform boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX companies_one_platform ON companies (is_platform) WHERE is_platform;
-- The platform company is created by the system, not by a member.
ALTER TABLE companies ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE jobs ADD COLUMN employer_name text CHECK (char_length(employer_name) <= 160);
ALTER TABLE jobs ADD COLUMN apply_url text CHECK (char_length(apply_url) <= 1000);

-- Each time a signed-in member goes to the employer's site from a listed job. The latest visit shows on the job
-- page as "You applied on the employer's site" until it expires after 30 days, like an application.
CREATE TABLE job_apply_clicks (
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clicks int NOT NULL DEFAULT 1,
  first_clicked_at timestamptz NOT NULL DEFAULT now(),
  last_clicked_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (job_id, user_id)
);
CREATE INDEX ON job_apply_clicks (user_id, last_clicked_at DESC);
