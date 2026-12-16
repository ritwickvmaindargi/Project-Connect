-- Phase 0 + Phase 1 schema. See docs/BRD.md s.8 and docs/DECISIONS.md.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Taxonomy (ADM-02) -----------------------------------------------------------
CREATE TABLE roles     (id serial PRIMARY KEY, name text NOT NULL, industry text NOT NULL CHECK (industry IN ('it','marketing')), active boolean NOT NULL DEFAULT true, UNIQUE (name, industry));
CREATE TABLE skills    (id serial PRIMARY KEY, name text NOT NULL UNIQUE, industry text CHECK (industry IN ('it','marketing')), active boolean NOT NULL DEFAULT true);
CREATE TABLE topics    (id serial PRIMARY KEY, name text NOT NULL UNIQUE, industry text CHECK (industry IN ('it','marketing')), active boolean NOT NULL DEFAULT true);
CREATE TABLE locations (id serial PRIMARY KEY, name text NOT NULL, state text, country char(2) NOT NULL DEFAULT 'IN', active boolean NOT NULL DEFAULT true, UNIQUE (name, country));

-- Accounts (ACC) ----------------------------------------------------------------
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  password_hash text,
  google_sub text UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  suspended_reason text,
  platform_role text NOT NULL DEFAULT 'user' CHECK (platform_role IN ('user','moderator','admin')),
  email_verified_at timestamptz,
  terms_accepted_at timestamptz NOT NULL,
  age_confirmed_at timestamptz NOT NULL,
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX ON sessions (user_id);

-- One-time tokens and codes: email verification, password reset, company domain / work-email codes.
CREATE TABLE one_time_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email','reset_password','work_email')),
  code_hash text NOT NULL,
  email citext,
  company_id uuid,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON one_time_codes (user_id, purpose);

CREATE TABLE consents (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL, -- terms, privacy, age18
  version text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);

-- Employee profile (EMP) ---------------------------------------------------------
CREATE TABLE employee_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  avatar_url text,
  headline text,
  location_id int REFERENCES locations(id),
  industry text CHECK (industry IN ('it','marketing')),
  primary_role_id int REFERENCES roles(id),
  summary text CHECK (char_length(summary) <= 1000),
  career_stage text NOT NULL CHECK (career_stage IN ('working','fresher')),
  open_to_work boolean NOT NULL DEFAULT false,
  otw_role_ids int[] NOT NULL DEFAULT '{}',
  otw_location_ids int[] NOT NULL DEFAULT '{}',
  phone text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX employee_profiles_name_trgm ON employee_profiles USING gin (name gin_trgm_ops);
CREATE TABLE profile_skills (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, skill_id int NOT NULL REFERENCES skills(id), PRIMARY KEY (user_id, skill_id));

CREATE TABLE education (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  institution text NOT NULL, degree text NOT NULL, field text,
  start_year int NOT NULL, end_year int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE certifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL, issuer text NOT NULL, issued_on date NOT NULL, expires_on date, credential_ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Companies (COM) ------------------------------------------------------------------
CREATE TABLE companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('company','agency')),
  industry text NOT NULL CHECK (industry IN ('it','marketing')),
  size_band text NOT NULL,
  website text NOT NULL,
  domain citext NOT NULL UNIQUE,
  hq_location_id int REFERENCES locations(id),
  about text,
  logo_url text,
  verification_status text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','under_review','verified','rejected')),
  domain_verified_at timestamptz,
  verified_at timestamptz,
  review_note text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  suspended_reason text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX companies_name_trgm ON companies USING gin (name gin_trgm_ops);

CREATE TABLE company_members (
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','admin','recruiter','content_editor')),
  added_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, user_id)
);
CREATE INDEX ON company_members (user_id);

-- Work emails a user has proven on a company's domain (needed for any company role).
CREATE TABLE work_emails (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email citext NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id)
);

CREATE TABLE company_policies (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  notice_period_days int, buyout_allowed boolean, work_mode text CHECK (work_mode IN ('onsite','hybrid','remote')),
  probation_months int, relocation_support boolean, default_visa_sponsorship boolean, default_hiring_foreigners boolean,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Employment verification (VER) ----------------------------------------------------
CREATE TABLE employment_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id),
  title text NOT NULL,
  employment_type text NOT NULL CHECK (employment_type IN ('full_time','contract','intern')),
  location text,
  start_date date NOT NULL,
  end_date date,
  is_current boolean NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','not_verified','rejected')),
  verified_via text, -- 'company' or 'work_email'
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id),
  rejection_reason text,
  resubmit_count int NOT NULL DEFAULT 0,
  proposed_title text,
  proposed_start_date date,
  reminder_sent_at timestamptz,
  exit_status text NOT NULL DEFAULT 'none' CHECK (exit_status IN ('none','requested','verified','not_verified','rejected','disputed')),
  exit_end_date date,
  exit_requested_at timestamptz,
  exit_recorded_by_company boolean NOT NULL DEFAULT false,
  exit_proposed_date date,
  exit_reason text,
  exit_reminder_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON employment_entries (user_id);
CREATE INDEX ON employment_entries (company_id, status);

-- Follow / block (FOL) ----------------------------------------------------------------
CREATE TABLE follows (
  follower_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('user','company')),
  target_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_user_id, target_type, target_id)
);
CREATE INDEX ON follows (target_type, target_id);
CREATE TABLE blocks (
  blocker_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_type text NOT NULL CHECK (blocked_type IN ('user','company')),
  blocked_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('block','mute')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_user_id, blocked_type, blocked_id, kind)
);

-- Jobs (JOB) ----------------------------------------------------------------------------
CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  created_by uuid NOT NULL REFERENCES users(id),
  title text NOT NULL,
  role_id int NOT NULL REFERENCES roles(id),
  description text NOT NULL,
  work_mode text NOT NULL CHECK (work_mode IN ('onsite','hybrid','remote')),
  employment_type text NOT NULL CHECK (employment_type IN ('full_time','contract','intern')),
  exp_min int NOT NULL, exp_max int NOT NULL,
  openings int NOT NULL DEFAULT 1,
  salary_min bigint, salary_max bigint,
  currency char(3) NOT NULL DEFAULT 'INR',
  pay_period text NOT NULL DEFAULT 'year' CHECK (pay_period IN ('year','month','hour')),
  visa_sponsorship boolean, hiring_foreigners boolean, relocation_support boolean,
  hiring_type text CHECK (hiring_type IN ('direct','on_behalf_of_client')),
  client_name text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','finalized','deleted','auto_closed')),
  published_at timestamptz,
  expires_at timestamptz,
  finalized_at timestamptz,
  deleted_at timestamptz,
  hired_count int,
  terms_updated_at timestamptz, -- JOB-06: last salary/visa change while open
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  search tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(description,''))) STORED
);
CREATE INDEX jobs_open_idx ON jobs (published_at DESC) WHERE status = 'open';
CREATE INDEX jobs_search_idx ON jobs USING gin (search);
CREATE INDEX ON jobs (company_id, status);
CREATE TABLE job_locations (job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, location_id int NOT NULL REFERENCES locations(id), PRIMARY KEY (job_id, location_id));
CREATE INDEX ON job_locations (location_id);
CREATE TABLE job_skills (job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, skill_id int NOT NULL REFERENCES skills(id), PRIMARY KEY (job_id, skill_id));

-- Applications (APP) ----------------------------------------------------------------------
CREATE TABLE applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note text CHECK (char_length(note) <= 500),
  profile_snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'applied',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  expiry_warned_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- APP-02: one active application per job per person (reapply allowed after expiry/withdrawal).
CREATE UNIQUE INDEX applications_one_active ON applications (job_id, user_id) WHERE status IN ('applied','viewed','shortlisted','interview');
CREATE INDEX ON applications (user_id);
CREATE INDEX ON applications (job_id, status);
CREATE INDEX applications_expiry_idx ON applications (expires_at) WHERE status IN ('applied','viewed','shortlisted','interview');
CREATE TABLE application_status_history (
  id bigserial PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  status text NOT NULL,
  changed_by uuid REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON application_status_history (application_id);

-- Notifications (NOT) -----------------------------------------------------------------------
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, created_at DESC);
CREATE TABLE notification_prefs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  in_app boolean NOT NULL DEFAULT true,
  email boolean NOT NULL DEFAULT true,
  push boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, type)
);
-- Emails written here instead of being sent when SMTP_URL is empty (local dev and tests).
CREATE TABLE dev_outbox (id bigserial PRIMARY KEY, to_email text NOT NULL, subject text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

-- Moderation and admin (MOD, ADM) ------------------------------------------------------------
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES users(id),
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'report' CHECK (kind IN ('report','impersonation')),
  reason text NOT NULL,
  details text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  resolved_by uuid REFERENCES users(id),
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON reports (status, created_at);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  actor_id uuid,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  before jsonb,
  after jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_log (target_type, target_id);
