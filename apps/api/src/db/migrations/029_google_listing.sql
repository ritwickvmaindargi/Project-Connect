-- Member profiles on Google (29 Dec 2026, Ritwick: yes, with an off switch). DECISIONS GS5, GS6.
ALTER TABLE users ADD COLUMN google_listing boolean NOT NULL DEFAULT true;
-- When the member was told that profiles can appear on Google. NULL for accounts from before this, until they see the notice:
-- their profile is not listed before that. People who join from now on accept the privacy policy that says so.
ALTER TABLE users ADD COLUMN google_listing_told_at timestamptz;
ALTER TABLE users ALTER COLUMN google_listing_told_at SET DEFAULT now();
