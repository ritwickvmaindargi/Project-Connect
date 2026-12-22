-- 21 Dec (Ritwick): sign up with LinkedIn or with a CV, and work history at companies that are not on Cohort.
-- Jobs at companies not on the platform cannot go to a company for approval, so they live in their own table
-- and always show as "Pending verification" (DECISIONS CV1-CV12). Moving one to a company on Cohort turns it
-- into a normal employment entry that the company approves.
CREATE TABLE outside_employment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_name text NOT NULL CHECK (char_length(company_name) BETWEEN 1 AND 160),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  employment_type text NOT NULL CHECK (employment_type IN ('full_time','contract','intern')),
  location text,
  start_date date NOT NULL,
  end_date date,
  is_current boolean NOT NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','cv','linkedin_pdf')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX ON outside_employment (user_id);

-- Sign in with LinkedIn (OpenID Connect): LinkedIn's member id, like google_sub.
ALTER TABLE users ADD COLUMN linkedin_sub text UNIQUE;

-- A LinkedIn sign-in for an email with no account yet: held for 30 minutes while the person picks
-- Working professional / Fresher / Student, confirms 18+ and accepts the terms.
CREATE TABLE pending_social_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  provider text NOT NULL CHECK (provider IN ('linkedin')),
  subject text NOT NULL,
  email citext NOT NULL,
  email_verified boolean NOT NULL,
  name text NOT NULL,
  picture_url text,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
