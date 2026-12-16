-- Phase 2: content (POST, CMT, REA, FEED, SRCH-04). See docs/BRD.md s.6.6 and docs/DECISIONS.md (P1-P12).

-- Posts: diaries and achievements are written by employees; blogs are written by a company member on behalf of the company.
CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('diary','achievement','blog')),
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- the person who wrote it (also for company posts)
  author_company_id uuid REFERENCES companies(id) ON DELETE CASCADE,  -- set for company posts (blogs)
  title text CHECK (char_length(title) <= 200),
  body text NOT NULL DEFAULT '',
  topic_id int REFERENCES topics(id),
  cover_url text,
  education_id uuid REFERENCES education(id) ON DELETE CASCADE,      -- achievement card source (POST-02)
  certification_id uuid REFERENCES certifications(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','deleted','removed')),
  published_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  removed_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  search tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(body,''))) STORED,
  CHECK ((type = 'blog') = (author_company_id IS NOT NULL)),
  CHECK (type <> 'diary' OR (char_length(body) <= 500 AND topic_id IS NOT NULL)),
  CHECK (type <> 'achievement' OR (char_length(body) <= 500 AND (education_id IS NOT NULL OR certification_id IS NOT NULL))),
  CHECK (type <> 'blog' OR char_length(body) <= 50000)
);
CREATE INDEX posts_feed_idx ON posts (published_at DESC, id DESC) WHERE status = 'published';
CREATE INDEX ON posts (author_user_id, published_at DESC);
CREATE INDEX ON posts (author_company_id, published_at DESC);
CREATE INDEX posts_search_idx ON posts USING gin (search);

-- Comments (CMT-01/02): two levels; replies to a reply attach to the top-level comment.
CREATE TABLE comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES comments(id) ON DELETE CASCADE,
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  as_company_id uuid REFERENCES companies(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','deleted','removed')),
  edited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON comments (post_id, created_at);
CREATE INDEX ON comments (author_user_id, created_at);

-- Likes (REA-01): one per person per post or comment.
CREATE TABLE reactions (
  target_type text NOT NULL CHECK (target_type IN ('post','comment')),
  target_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (target_type, target_id, user_id)
);

-- FEED-02: muted topics.
CREATE TABLE topic_mutes (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id int NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, topic_id)
);
