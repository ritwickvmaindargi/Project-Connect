-- Everyone's visits show (26 Dec 2026, Ritwick): no question and no private option. DECISIONS PV2, PV3.
ALTER TABLE users DROP COLUMN show_profile_visits;
-- When the member was told that profile visits are shown. NULL for accounts from before this, until they see the notice;
-- people who join from now on accept the privacy policy that says so.
ALTER TABLE users ADD COLUMN profile_views_told_at timestamptz;
ALTER TABLE users ALTER COLUMN profile_views_told_at SET DEFAULT now();
