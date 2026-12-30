-- 30 Dec (Ritwick: "all industries like music, lawyers and education"): 15 more industries.
-- Keep this list in step with INDUSTRIES in packages/shared. New roles, skills and topics are seeded from taxonomy.ts.

ALTER TABLE roles DROP CONSTRAINT roles_industry_check;
ALTER TABLE roles ADD CONSTRAINT roles_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal','arts','hospitality','retail','construction','agriculture','energy','transport','government','nonprofit','science','sports','fashion','beauty','trades','telecom'));
ALTER TABLE skills DROP CONSTRAINT skills_industry_check;
ALTER TABLE skills ADD CONSTRAINT skills_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal','arts','hospitality','retail','construction','agriculture','energy','transport','government','nonprofit','science','sports','fashion','beauty','trades','telecom'));
ALTER TABLE topics DROP CONSTRAINT topics_industry_check;
ALTER TABLE topics ADD CONSTRAINT topics_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal','arts','hospitality','retail','construction','agriculture','energy','transport','government','nonprofit','science','sports','fashion','beauty','trades','telecom'));
ALTER TABLE employee_profiles DROP CONSTRAINT employee_profiles_industry_check;
ALTER TABLE employee_profiles ADD CONSTRAINT employee_profiles_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal','arts','hospitality','retail','construction','agriculture','energy','transport','government','nonprofit','science','sports','fashion','beauty','trades','telecom'));
ALTER TABLE companies DROP CONSTRAINT companies_industry_check;
ALTER TABLE companies ADD CONSTRAINT companies_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal','arts','hospitality','retail','construction','agriculture','energy','transport','government','nonprofit','science','sports','fashion','beauty','trades','telecom'));
ALTER TABLE cert_catalog DROP CONSTRAINT cert_catalog_industry_check;
ALTER TABLE cert_catalog ADD CONSTRAINT cert_catalog_industry_check CHECK (industry IN ('it','marketing','hr','finance','sales','operations','consulting','healthcare','education','engineering','media','legal','arts','hospitality','retail','construction','agriculture','energy','transport','government','nonprofit','science','sports','fashion','beauty','trades','telecom'));

-- Topics that fit a new industry better move there. They keep their ids, so posts and muted topics are untouched.
UPDATE topics SET industry = 'arts' WHERE name IN ('Music production', 'Live music and performance', 'Theatre');
UPDATE topics SET industry = 'hospitality' WHERE name IN ('Hotel operations', 'Restaurant and food service', 'Travel and tourism operations');
UPDATE topics SET industry = 'retail' WHERE name IN ('Retail operations', 'Store management', 'E-commerce operations', 'Quick commerce');
UPDATE topics SET industry = 'transport' WHERE name IN ('Air cargo', 'Ports and maritime', 'Airline operations', 'Transport and fleet');
UPDATE topics SET industry = 'construction' WHERE name IN ('Civil and construction', 'Roads and highways', 'Bridges and tunnels', 'Building information modelling', 'Construction management', 'Site engineering', 'Quantity surveying', 'Real estate development', 'Architecture', 'Interior design', 'Urban planning', 'Green buildings');
UPDATE topics SET industry = 'energy' WHERE name IN ('Oil and gas', 'Petrochemicals', 'Power generation', 'Power transmission and distribution', 'Solar energy', 'Wind energy', 'Green hydrogen', 'Energy efficiency', 'Nuclear energy', 'Environmental engineering', 'Water and wastewater');
UPDATE topics SET industry = 'agriculture' WHERE name IN ('Food processing', 'Agricultural engineering');
UPDATE topics SET industry = 'fashion' WHERE name IN ('Fashion design', 'Textile manufacturing');
UPDATE topics SET industry = 'telecom' WHERE name IN ('Telecom engineering');
