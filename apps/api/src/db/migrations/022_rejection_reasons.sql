-- A reason with every rejection (23 Dec 2026, DECISIONS RJ1-RJ8).
-- Applications rejected before this have no reason, so the column stays nullable; the API requires one from now on.
ALTER TABLE applications ADD COLUMN rejection_reason text CHECK (rejection_reason IN
  ('missing_skills','needs_experience','overqualified','location_or_visa','salary_or_notice','interview','closer_match','role_on_hold'));

-- Which skills were missing, when the reason is missing_skills.
CREATE TABLE application_missing_skills (
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  skill_id int NOT NULL REFERENCES skills(id),
  PRIMARY KEY (application_id, skill_id)
);

-- Skills a course teaches, set in the course editor, so a missing skill can point to a course.
CREATE TABLE course_skills (
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  skill_id int NOT NULL REFERENCES skills(id),
  PRIMARY KEY (course_id, skill_id)
);
CREATE INDEX ON course_skills (skill_id);
