-- 17 Dec (Ritwick): more industries than IT and Marketing, more regions (seeded from taxonomy.ts),
-- and "my role is not listed" with the person's own role. Keep this list in step with INDUSTRIES in packages/shared.

ALTER TABLE roles DROP CONSTRAINT roles_industry_check;
ALTER TABLE roles ADD CONSTRAINT roles_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal'));
ALTER TABLE skills DROP CONSTRAINT skills_industry_check;
ALTER TABLE skills ADD CONSTRAINT skills_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal'));
ALTER TABLE topics DROP CONSTRAINT topics_industry_check;
ALTER TABLE topics ADD CONSTRAINT topics_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal'));
ALTER TABLE employee_profiles DROP CONSTRAINT employee_profiles_industry_check;
ALTER TABLE employee_profiles ADD CONSTRAINT employee_profiles_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal'));
ALTER TABLE companies DROP CONSTRAINT companies_industry_check;
ALTER TABLE companies ADD CONSTRAINT companies_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal'));
ALTER TABLE cert_catalog DROP CONSTRAINT cert_catalog_industry_check;
ALTER TABLE cert_catalog ADD CONSTRAINT cert_catalog_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal'));

ALTER TABLE employee_profiles ADD COLUMN custom_role text CHECK (char_length(custom_role) BETWEEN 2 AND 80);
-- One or the other: a role from the list, or the person's own words.
ALTER TABLE employee_profiles ADD CONSTRAINT employee_profiles_one_role CHECK (primary_role_id IS NULL OR custom_role IS NULL);
