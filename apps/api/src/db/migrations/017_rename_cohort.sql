-- The platform is now called Cohort (Ritwick, 21 Dec 2026). Course certifications already issued
-- carried the old issuer name; the platform company row is renamed from config on its next use.
UPDATE certifications SET issuer = 'Cohort courses' WHERE issuer = 'Connect courses' AND course_badge_id IS NOT NULL;
UPDATE companies SET name = 'Cohort', about = replace(about, 'listed by the Connect team', 'listed by the Cohort team') WHERE is_platform AND name = 'Connect';
