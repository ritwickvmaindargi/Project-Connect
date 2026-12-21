-- Courses tab (17 Dec 2026). Spec: "Courses tab requirements" doc; decisions C1-C12 in docs/DECISIONS.md.
-- Platform-owned courses: chapters (one page each, Markdown like blogs), then one timed exam.
-- Passing issues a badge, a certificate with a public verification code, and a platform-verified certification.

CREATE TABLE courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
  industry text NOT NULL,
  level text NOT NULL DEFAULT 'beginner' CHECK (level IN ('beginner','intermediate','advanced')),
  price_inr int NOT NULL DEFAULT 0 CHECK (price_inr >= 0), -- 0 = free (Q1: set by hand per course)
  cover_url text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','retired')),
  pass_mark int NOT NULL DEFAULT 70 CHECK (pass_mark BETWEEN 1 AND 100),
  questions_drawn int NOT NULL DEFAULT 20 CHECK (questions_drawn BETWEEN 1 AND 100),
  time_limit_min int NOT NULL DEFAULT 30 CHECK (time_limit_min BETWEEN 1 AND 240),
  cert_catalog_id int REFERENCES cert_catalog(id), -- Q12: passing meets this must-have certification
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX ON courses (status, industry);

CREATE TABLE course_roles (
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  role_id int NOT NULL REFERENCES roles(id),
  PRIMARY KEY (course_id, role_id)
);

CREATE TABLE course_chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position int NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 50000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE course_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  chapter_id uuid REFERENCES course_chapters(id) ON DELETE SET NULL, -- used to name weak chapters in results
  text text NOT NULL CHECK (char_length(text) BETWEEN 3 AND 1000),
  options jsonb NOT NULL,       -- array of 2-6 option strings
  correct int[] NOT NULL,       -- indexes into options; more than one = "choose all that apply"
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON course_questions (course_id);

-- One enrolment per person per course. A new purchase after the window closes reuses the row.
CREATE TABLE course_enrolments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('free','purchase','admin_grant','renewal')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  finish_by timestamptz NOT NULL,          -- Q14: chapters must be finished within 3 months (was 12; changed in 014)
  chapters_done_at timestamptz,            -- set when the last chapter is done; opens the exam
  exam_closes_at timestamptz,              -- chapters_done_at + 3 months: content and exam close then
  attempts_allowed int NOT NULL DEFAULT 3, -- Q5: 3 included, +3 per retake pack
  passed_at timestamptz,
  UNIQUE (user_id, course_id)
);

CREATE TABLE course_progress (
  enrolment_id uuid NOT NULL REFERENCES course_enrolments(id) ON DELETE CASCADE,
  chapter_id uuid NOT NULL REFERENCES course_chapters(id) ON DELETE CASCADE,
  done_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (enrolment_id, chapter_id)
);

CREATE TABLE course_exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrolment_id uuid NOT NULL REFERENCES course_enrolments(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,             -- timer end, enforced on the server
  submitted_at timestamptz,
  questions jsonb NOT NULL,                -- [{id, order:[option indexes as shown]}]
  answers jsonb,
  score int,
  passed boolean
);
CREATE INDEX ON course_exam_attempts (enrolment_id, started_at);
CREATE UNIQUE INDEX course_one_open_attempt ON course_exam_attempts (enrolment_id) WHERE submitted_at IS NULL;

CREATE TABLE course_badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,         -- Q6: 2 years after it is earned
  score int NOT NULL,
  verify_code text NOT NULL UNIQUE,
  revoked_at timestamptz,
  revoked_reason text,
  UNIQUE (user_id, course_id)
);

-- The badge also appears as a certification on the profile, marked verified by the platform (not self-declared).
ALTER TABLE certifications ADD COLUMN course_badge_id uuid UNIQUE REFERENCES course_badges(id) ON DELETE CASCADE;

-- Course chapter images go through the same upload as blog images.
ALTER TABLE media DROP CONSTRAINT media_purpose_check;
ALTER TABLE media ADD CONSTRAINT media_purpose_check CHECK (purpose IN ('avatar','logo','team_photo','blog_image','course_image'));
