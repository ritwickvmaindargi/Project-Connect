-- Posting topics are about the industry only (17 Dec, Ritwick: "Posting topics need to be related to industry only").
-- Every active topic now belongs to an industry. General career topics are retired: existing posts keep their label,
-- but nobody can pick them for a new post and they leave the topic filters.
UPDATE topics SET industry = 'it'        WHERE name IN ('Engineering', 'Product', 'Design', 'Data', 'Cloud and DevOps', 'Security');
UPDATE topics SET industry = 'marketing' WHERE name IN ('Digital marketing', 'Brand and content', 'Growth');
UPDATE topics SET active = false WHERE industry IS NULL;
ALTER TABLE topics ADD CONSTRAINT topics_active_need_industry CHECK (NOT active OR industry IS NOT NULL);
