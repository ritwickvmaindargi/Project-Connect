-- Phase 3: pictures, team photos, off-topic flags, certification catalogue, must-have certifications,
-- saved jobs. See docs/DECISIONS.md (Q1-Q12).

-- Uploaded images (Q1). Kept in Postgres so the free demo needs no extra storage account.
-- Images are re-encoded to WebP on upload, which also strips EXIF data (POST-03).
CREATE TABLE media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid REFERENCES companies(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('avatar','logo','team_photo','blog_image')),
  mime text NOT NULL,
  width int NOT NULL,
  height int NOT NULL,
  bytes bytea NOT NULL,
  size int NOT NULL,
  attached boolean NOT NULL DEFAULT false, -- false until used; unattached uploads are removed after a day
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON media (owner_user_id, created_at);
CREATE INDEX media_unattached_idx ON media (created_at) WHERE NOT attached;

-- Team photo posts (POST-03).
ALTER TABLE posts DROP CONSTRAINT posts_type_check;
ALTER TABLE posts ADD CONSTRAINT posts_type_check CHECK (type IN ('diary','achievement','blog','team_photo'));
ALTER TABLE posts DROP CONSTRAINT posts_check;
ALTER TABLE posts ADD CONSTRAINT posts_company_check CHECK ((type IN ('blog','team_photo')) = (author_company_id IS NOT NULL));
ALTER TABLE posts ADD CONSTRAINT posts_team_photo_check CHECK (type <> 'team_photo' OR char_length(body) <= 500);

CREATE TABLE post_media (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  position int NOT NULL,
  PRIMARY KEY (post_id, media_id)
);
CREATE TABLE post_tags (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  removed_at timestamptz, -- the tagged person removed their tag
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX ON post_tags (user_id);

-- Off-topic flags (Q4): one per reader per post.
CREATE TABLE post_flags (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id int REFERENCES topics(id), -- the topic the post had when flagged
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
ALTER TABLE posts ADD COLUMN off_topic_at timestamptz;      -- set when flags reach the threshold
ALTER TABLE posts ADD COLUMN off_topic_cleared_at timestamptz; -- a moderator kept the post in its topic

-- Certification catalogue (Q6) used for must-have certifications on jobs.
CREATE TABLE cert_catalog (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  issuer text NOT NULL,
  industry text CHECK (industry IN ('it','marketing')),
  active boolean NOT NULL DEFAULT true
);
ALTER TABLE certifications ADD COLUMN catalog_id int REFERENCES cert_catalog(id);

CREATE TABLE job_required_certs (
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  catalog_id int NOT NULL REFERENCES cert_catalog(id),
  PRIMARY KEY (job_id, catalog_id)
);

-- Saved jobs (SRCH-05).
CREATE TABLE saved_jobs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, job_id)
);
