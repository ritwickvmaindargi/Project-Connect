-- 21 Dec: skills used across industries have no industry, so anyone can pick them (taxonomy.ts SHARED_SKILLS).
-- Skill names are unique, so the ones that belonged to one industry move here and keep their ids (profiles and jobs keep them).
UPDATE skills SET industry = NULL WHERE name IN (
  'Adobe Photoshop', 'Agile', 'Data Analysis', 'Excel', 'Figma', 'Financial Modelling', 'Power BI', 'Program Management', 'Project Management',
  'Requirements Gathering', 'Risk Management', 'SAP', 'Salesforce', 'Scrum', 'Six Sigma', 'Stakeholder Management', 'Microsoft Office', 'PowerPoint',
  'Jira', 'Communication', 'Team Leadership', 'Problem Solving', 'Presentation Skills', 'Negotiation'
);
