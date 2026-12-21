-- 17 Dec (Ritwick): people can tag their company, verified colleagues and followers in their own posts,
-- and "Student" joins Working professional and Fresher. Students and Freshers cannot add work experience.

ALTER TABLE employee_profiles DROP CONSTRAINT employee_profiles_career_stage_check;
ALTER TABLE employee_profiles ADD CONSTRAINT employee_profiles_career_stage_check CHECK (career_stage IN ('working','fresher','student'));

-- People tags reuse post_tags (team photos). A post can also tag one company: the author's current employer.
CREATE TABLE post_company_tags (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  removed_at timestamptz, -- a company Owner or Admin removed the tag
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, company_id)
);
CREATE INDEX ON post_company_tags (company_id);
