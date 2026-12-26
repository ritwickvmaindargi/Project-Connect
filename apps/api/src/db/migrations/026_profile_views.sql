-- Who viewed your profile (26 Dec 2026, Ritwick). DECISIONS PV1-PV8.
-- NULL = not told yet, so their visits are not recorded; true = visits show with their name; false = private.
ALTER TABLE users ADD COLUMN show_profile_visits boolean;

-- One row per visitor and profile, holding only the latest visit. Rows are deleted after LIMITS.profileViewDays.
CREATE TABLE profile_views (
  viewed_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (viewed_user_id, viewer_user_id),
  CHECK (viewed_user_id <> viewer_user_id)
);
CREATE INDEX ON profile_views (viewer_user_id);
CREATE INDEX ON profile_views (viewed_at);
