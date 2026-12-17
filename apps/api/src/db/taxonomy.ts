/** Starter lists for launch (A8: to be reviewed by the product owner; admins can edit them in the console). */
export const ROLES: Record<"it" | "marketing", string[]> = {
  it: [
    "Software Engineer", "Frontend Engineer", "Backend Engineer", "Full Stack Engineer", "Mobile Engineer", "DevOps Engineer",
    "Site Reliability Engineer", "Cloud Engineer", "Data Engineer", "Data Scientist", "Machine Learning Engineer", "QA Engineer",
    "Security Engineer", "Engineering Manager", "Product Manager", "UI/UX Designer", "Solutions Architect", "Database Administrator",
    "Technical Support Engineer", "Business Analyst",
  ],
  marketing: [
    "Digital Marketing Specialist", "Performance Marketing Manager", "SEO Specialist", "Content Marketer", "Content Writer",
    "Social Media Manager", "Brand Manager", "Product Marketing Manager", "Marketing Manager", "Growth Marketer", "Email Marketing Specialist",
    "Marketing Analyst", "Public Relations Manager", "Copywriter", "Graphic Designer", "Community Manager", "Event Marketing Manager",
    "Marketing Operations Manager",
  ],
};
export const SKILLS: Record<"it" | "marketing", string[]> = {
  it: [
    "JavaScript", "TypeScript", "React", "Angular", "Vue.js", "Node.js", "Java", "Spring Boot", "Python", "Django", "Go", "C#", ".NET", "Kotlin",
    "Swift", "Flutter", "React Native", "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "AWS", "Azure", "Google Cloud", "Docker", "Kubernetes",
    "Terraform", "CI/CD", "Linux", "Git", "REST APIs", "GraphQL", "Microservices", "Machine Learning", "Deep Learning", "Data Analysis",
    "Pandas", "Spark", "Selenium", "Test Automation", "Cybersecurity", "Figma", "System Design", "Agile",
  ],
  marketing: [
    "SEO", "SEM", "Google Ads", "Meta Ads", "Google Analytics", "Content Strategy", "Copywriting", "Social Media Marketing", "Email Marketing",
    "Marketing Automation", "HubSpot", "Salesforce Marketing Cloud", "Brand Strategy", "Market Research", "Influencer Marketing", "Public Relations",
    "Campaign Management", "Conversion Rate Optimization", "Affiliate Marketing", "Video Marketing", "Canva", "Adobe Photoshop", "Event Management",
    "Product Marketing", "Marketing Analytics",
  ],
};
/** Posting topics, by industry. Only industry topics can be used for posts (17 Dec: "related to industry only"). */
export const TOPICS: Record<"it" | "marketing", string[]> = {
  it: [
    "Engineering", "Product", "Design", "Data", "Cloud and DevOps", "Security", "AI and machine learning", "Testing and QA",
    "Mobile development", "IT services and support",
  ],
  marketing: [
    "Digital marketing", "Brand and content", "Growth", "SEO and search ads", "Social media", "Performance marketing",
    "Marketing analytics", "PR and communications", "Email and CRM",
  ],
};
export const LOCATIONS: [string, string | null, string][] = [
  ["Bengaluru", "Karnataka", "IN"], ["Mumbai", "Maharashtra", "IN"], ["Pune", "Maharashtra", "IN"], ["Hyderabad", "Telangana", "IN"],
  ["Chennai", "Tamil Nadu", "IN"], ["Delhi", "Delhi", "IN"], ["Gurugram", "Haryana", "IN"], ["Noida", "Uttar Pradesh", "IN"],
  ["Kolkata", "West Bengal", "IN"], ["Ahmedabad", "Gujarat", "IN"], ["Kochi", "Kerala", "IN"], ["Thiruvananthapuram", "Kerala", "IN"],
  ["Coimbatore", "Tamil Nadu", "IN"], ["Jaipur", "Rajasthan", "IN"], ["Chandigarh", "Chandigarh", "IN"], ["Indore", "Madhya Pradesh", "IN"],
  ["Bhubaneswar", "Odisha", "IN"], ["Remote (India)", null, "IN"],
  ["Singapore", null, "SG"], ["Dubai", null, "AE"], ["London", null, "GB"], ["Berlin", null, "DE"], ["New York", null, "US"],
  ["San Francisco", null, "US"], ["Toronto", null, "CA"], ["Sydney", null, "AU"], ["Remote (Worldwide)", null, "ZZ"],
];

/** Phase 3 (Q6): starter certification catalogue used for must-have certifications on jobs. Admins can edit it. */
export const CERTIFICATIONS: [name: string, issuer: string, industry: "it" | "marketing"][] = [
  ["AWS Certified Cloud Practitioner", "Amazon Web Services", "it"],
  ["AWS Certified Solutions Architect – Associate", "Amazon Web Services", "it"],
  ["AWS Certified Developer – Associate", "Amazon Web Services", "it"],
  ["AWS Certified DevOps Engineer – Professional", "Amazon Web Services", "it"],
  ["Microsoft Certified: Azure Fundamentals (AZ-900)", "Microsoft", "it"],
  ["Microsoft Certified: Azure Administrator Associate (AZ-104)", "Microsoft", "it"],
  ["Microsoft Certified: Azure Developer Associate (AZ-204)", "Microsoft", "it"],
  ["Google Cloud Associate Cloud Engineer", "Google Cloud", "it"],
  ["Google Cloud Professional Cloud Architect", "Google Cloud", "it"],
  ["Certified Kubernetes Administrator (CKA)", "The Linux Foundation", "it"],
  ["Certified Kubernetes Application Developer (CKAD)", "The Linux Foundation", "it"],
  ["HashiCorp Certified: Terraform Associate", "HashiCorp", "it"],
  ["Oracle Certified Professional: Java SE Developer", "Oracle", "it"],
  ["CompTIA Security+", "CompTIA", "it"],
  ["Certified Information Systems Security Professional (CISSP)", "ISC2", "it"],
  ["Certified Ethical Hacker (CEH)", "EC-Council", "it"],
  ["ISTQB Certified Tester Foundation Level", "ISTQB", "it"],
  ["Certified ScrumMaster (CSM)", "Scrum Alliance", "it"],
  ["Professional Scrum Master I (PSM I)", "Scrum.org", "it"],
  ["Project Management Professional (PMP)", "PMI", "it"],
  ["Google Ads Search Certification", "Google", "marketing"],
  ["Google Ads Display Certification", "Google", "marketing"],
  ["Google Analytics Certification", "Google", "marketing"],
  ["Meta Certified Digital Marketing Associate", "Meta", "marketing"],
  ["Meta Certified Media Buying Professional", "Meta", "marketing"],
  ["HubSpot Inbound Marketing Certification", "HubSpot Academy", "marketing"],
  ["HubSpot Content Marketing Certification", "HubSpot Academy", "marketing"],
  ["HubSpot Email Marketing Certification", "HubSpot Academy", "marketing"],
  ["Salesforce Certified Marketing Cloud Email Specialist", "Salesforce", "marketing"],
  ["SEMrush SEO Toolkit Certification", "Semrush Academy", "marketing"],
];
