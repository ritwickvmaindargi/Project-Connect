import type { Industry } from "@connect/shared";

/** Starter lists for launch (A8: to be reviewed by the product owner; admins can edit them in the console). */
export const ROLES: Record<Industry, string[]> = {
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
  hr: [
    "HR Generalist", "HR Business Partner", "HR Manager", "Talent Acquisition Specialist", "Technical Recruiter", "Recruitment Consultant",
    "Talent Acquisition Manager", "Compensation and Benefits Specialist", "Payroll Specialist", "Learning and Development Manager",
    "Employee Relations Specialist", "HR Operations Executive", "People Analytics Specialist", "Chief People Officer",
  ],
  finance: [
    "Accountant", "Chartered Accountant", "Financial Analyst", "FP&A Manager", "Auditor", "Tax Consultant", "Finance Manager",
    "Accounts Payable Executive", "Credit Analyst", "Investment Analyst", "Risk Analyst", "Treasury Analyst", "Chief Financial Officer",
  ],
  sales: [
    "Sales Executive", "Inside Sales Representative", "Business Development Executive", "Business Development Manager", "Account Executive",
    "Key Account Manager", "Sales Manager", "Pre-Sales Consultant", "Customer Success Manager", "Channel Sales Manager", "Regional Sales Head",
  ],
  operations: [
    "Operations Executive", "Operations Manager", "Supply Chain Analyst", "Supply Chain Manager", "Procurement Specialist", "Logistics Coordinator",
    "Warehouse Manager", "Inventory Planner", "Demand Planner", "Vendor Manager", "Customer Support Executive", "Process Excellence Lead",
  ],
  consulting: [
    "Business Consultant", "Management Consultant", "Strategy Consultant", "Associate Consultant", "Senior Consultant", "Engagement Manager",
    "Functional Consultant", "Technology Consultant", "Risk Consultant", "Partner",
  ],
  healthcare: [
    "Doctor", "Nurse", "Pharmacist", "Medical Representative", "Clinical Research Associate", "Clinical Data Manager", "Medical Coder",
    "Hospital Administrator", "Lab Technician", "Regulatory Affairs Specialist", "Pharmacovigilance Associate", "Physiotherapist",
  ],
  education: [
    "Teacher", "Lecturer", "Professor", "Academic Counsellor", "Instructional Designer", "Corporate Trainer", "Curriculum Developer",
    "School Principal", "Admissions Counsellor", "Education Program Manager", "Tutor",
  ],
  engineering: [
    "Mechanical Engineer", "Electrical Engineer", "Civil Engineer", "Electronics Engineer", "Production Engineer", "Quality Engineer",
    "Design Engineer", "Maintenance Engineer", "Plant Manager", "Project Engineer", "Site Engineer", "Health and Safety Officer",
  ],
  media: [
    "Journalist", "Editor", "Video Editor", "Photographer", "Art Director", "Creative Director", "Animator", "Illustrator", "Producer",
    "Content Creator", "Motion Graphics Designer", "UX Writer",
  ],
  legal: [
    "Lawyer", "Legal Counsel", "Corporate Lawyer", "Paralegal", "Company Secretary", "Compliance Officer", "Contract Manager",
    "Legal Associate", "Intellectual Property Specialist", "Data Protection Officer",
  ],
};
export const SKILLS: Record<Industry, string[]> = {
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
  hr: [
    "Talent Acquisition", "Technical Recruiting", "Sourcing", "Interviewing", "Onboarding", "Employee Engagement", "Performance Management",
    "Compensation and Benefits", "Payroll", "Labour Law", "HRIS", "Workday", "SAP SuccessFactors", "People Analytics", "Learning and Development",
  ],
  finance: [
    "Accounting", "Financial Reporting", "Financial Modelling", "Budgeting and Forecasting", "GST", "Income Tax", "Audit", "IFRS", "Ind AS",
    "Tally", "SAP FICO", "Excel", "Valuation", "Risk Management", "Treasury",
  ],
  sales: [
    "B2B Sales", "B2C Sales", "Lead Generation", "Cold Calling", "Negotiation", "Account Management", "CRM", "Salesforce CRM", "HubSpot CRM",
    "Sales Forecasting", "Channel Partnerships", "Solution Selling", "Customer Success",
  ],
  operations: [
    "Supply Chain Management", "Procurement", "Logistics", "Inventory Management", "Demand Planning", "Vendor Management", "Lean", "Six Sigma",
    "SAP MM", "Warehouse Management", "Process Improvement", "Customer Support",
  ],
  consulting: [
    "Business Analysis", "Strategy", "Stakeholder Management", "Problem Solving", "Process Mapping", "Change Management", "Presentation Skills",
    "Market Sizing", "Due Diligence", "Project Management",
  ],
  healthcare: [
    "Patient Care", "Clinical Research", "Good Clinical Practice", "Medical Coding", "Pharmacovigilance", "Regulatory Affairs", "Hospital Management",
    "Medical Writing", "Healthcare Compliance", "Laboratory Techniques",
  ],
  education: [
    "Teaching", "Curriculum Design", "Instructional Design", "Classroom Management", "E-learning", "Assessment Design", "Mentoring",
    "Learning Management Systems", "Public Speaking", "Student Counselling",
  ],
  engineering: [
    "AutoCAD", "SolidWorks", "CATIA", "ANSYS", "PLC Programming", "Quality Control", "Lean Manufacturing", "Project Planning", "Primavera",
    "Health and Safety", "Maintenance Planning", "Electrical Design", "Structural Design",
  ],
  media: [
    "Video Editing", "Adobe Premiere Pro", "After Effects", "Photography", "Storytelling", "Journalism", "Editing and Proofreading", "Illustration",
    "Animation", "Adobe Illustrator", "Scriptwriting", "Podcast Production",
  ],
  legal: [
    "Contract Drafting", "Legal Research", "Corporate Law", "Compliance", "Litigation", "Intellectual Property", "Data Protection", "Company Law",
    "Due Diligence (Legal)", "Labour and Employment Law", "Negotiation (Legal)",
  ],
};
/** Posting topics, by industry. Only industry topics can be used for posts (17 Dec: "related to industry only"). */
export const TOPICS: Record<Industry, string[]> = {
  it: [
    "Engineering", "Product", "Design", "Data", "Cloud and DevOps", "Security", "AI and machine learning", "Testing and QA",
    "Mobile development", "IT services and support",
  ],
  marketing: [
    "Digital marketing", "Brand and content", "Growth", "SEO and search ads", "Social media", "Performance marketing",
    "Marketing analytics", "PR and communications", "Email and CRM",
  ],
  hr: ["Hiring and interviews", "Recruiting", "Employee experience", "Compensation and benefits", "Learning and development", "HR policy and labour law", "Workplace culture"],
  finance: ["Accounting", "Tax and GST", "Audit", "Investing and markets", "Corporate finance", "Fintech"],
  sales: ["Selling", "Business development", "Key accounts", "Customer success", "Sales tools"],
  operations: ["Supply chain", "Logistics", "Procurement", "Process improvement", "Customer support"],
  consulting: ["Strategy", "Client work", "Business analysis", "Change management"],
  healthcare: ["Clinical practice", "Clinical research", "Pharma", "Health tech", "Hospital management"],
  education: ["Teaching", "Edtech", "Curriculum and assessment", "Corporate training"],
  engineering: ["Manufacturing", "Quality and safety", "Civil and construction", "Electrical and electronics", "Mechanical design"],
  media: ["Journalism", "Video and film", "Design and illustration", "Writing and editing", "Creator work"],
  legal: ["Corporate law", "Compliance", "Contracts", "Data protection", "Litigation"],
};
export const LOCATIONS: [string, string | null, string][] = [
  ["Bengaluru", "Karnataka", "IN"], ["Mumbai", "Maharashtra", "IN"], ["Pune", "Maharashtra", "IN"], ["Hyderabad", "Telangana", "IN"],
  ["Chennai", "Tamil Nadu", "IN"], ["Delhi", "Delhi", "IN"], ["Gurugram", "Haryana", "IN"], ["Noida", "Uttar Pradesh", "IN"],
  ["Kolkata", "West Bengal", "IN"], ["Ahmedabad", "Gujarat", "IN"], ["Kochi", "Kerala", "IN"], ["Thiruvananthapuram", "Kerala", "IN"],
  ["Coimbatore", "Tamil Nadu", "IN"], ["Jaipur", "Rajasthan", "IN"], ["Chandigarh", "Chandigarh", "IN"], ["Indore", "Madhya Pradesh", "IN"],
  ["Bhubaneswar", "Odisha", "IN"], ["Remote (India)", null, "IN"],
  ["Lucknow", "Uttar Pradesh", "IN"], ["Nagpur", "Maharashtra", "IN"], ["Nashik", "Maharashtra", "IN"], ["Surat", "Gujarat", "IN"],
  ["Vadodara", "Gujarat", "IN"], ["Visakhapatnam", "Andhra Pradesh", "IN"], ["Vijayawada", "Andhra Pradesh", "IN"], ["Mysuru", "Karnataka", "IN"],
  ["Mangaluru", "Karnataka", "IN"], ["Madurai", "Tamil Nadu", "IN"], ["Goa", "Goa", "IN"], ["Bhopal", "Madhya Pradesh", "IN"],
  ["Patna", "Bihar", "IN"], ["Guwahati", "Assam", "IN"], ["Dehradun", "Uttarakhand", "IN"], ["Mohali", "Punjab", "IN"], ["Ludhiana", "Punjab", "IN"],
  ["Ranchi", "Jharkhand", "IN"], ["Raipur", "Chhattisgarh", "IN"],
  // Beyond India (17 Dec: "add more regions").
  ["Dubai", null, "AE"], ["Abu Dhabi", null, "AE"], ["Riyadh", null, "SA"], ["Jeddah", null, "SA"], ["Doha", null, "QA"], ["Muscat", null, "OM"],
  ["Kuwait City", null, "KW"], ["Manama", null, "BH"],
  ["Singapore", null, "SG"], ["Kuala Lumpur", null, "MY"], ["Jakarta", null, "ID"], ["Bangkok", null, "TH"], ["Manila", null, "PH"],
  ["Ho Chi Minh City", null, "VN"], ["Hong Kong", null, "HK"], ["Tokyo", null, "JP"], ["Seoul", null, "KR"],
  ["Dhaka", null, "BD"], ["Colombo", null, "LK"], ["Kathmandu", null, "NP"],
  ["Sydney", null, "AU"], ["Melbourne", null, "AU"], ["Brisbane", null, "AU"], ["Auckland", null, "NZ"],
  ["London", null, "GB"], ["Manchester", null, "GB"], ["Edinburgh", null, "GB"], ["Dublin", null, "IE"], ["Amsterdam", null, "NL"],
  ["Berlin", null, "DE"], ["Munich", null, "DE"], ["Frankfurt", null, "DE"], ["Paris", null, "FR"], ["Zurich", null, "CH"], ["Stockholm", null, "SE"],
  ["Copenhagen", null, "DK"], ["Warsaw", null, "PL"], ["Madrid", null, "ES"], ["Lisbon", null, "PT"], ["Milan", null, "IT"],
  ["New York", "New York", "US"], ["San Francisco", "California", "US"], ["Seattle", "Washington", "US"], ["Austin", "Texas", "US"],
  ["Dallas", "Texas", "US"], ["Chicago", "Illinois", "US"], ["Boston", "Massachusetts", "US"], ["Atlanta", "Georgia", "US"],
  ["Toronto", "Ontario", "CA"], ["Vancouver", "British Columbia", "CA"], ["Montreal", "Quebec", "CA"],
  ["Nairobi", null, "KE"], ["Lagos", null, "NG"], ["Johannesburg", null, "ZA"], ["Cape Town", null, "ZA"], ["Cairo", null, "EG"],
  ["São Paulo", null, "BR"], ["Mexico City", null, "MX"],
  ["Remote (Middle East)", null, "ZZ"], ["Remote (Europe)", null, "ZZ"], ["Remote (North America)", null, "ZZ"], ["Remote (Asia Pacific)", null, "ZZ"],
  ["Remote (Worldwide)", null, "ZZ"],
];

/** Phase 3 (Q6): starter certification catalogue used for must-have certifications on jobs. Admins can edit it. */
export const CERTIFICATIONS: [name: string, issuer: string, industry: Industry][] = [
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
  ["SHRM Certified Professional (SHRM-CP)", "SHRM", "hr"],
  ["SHRM Senior Certified Professional (SHRM-SCP)", "SHRM", "hr"],
  ["CIPD Level 5 Associate Diploma in People Management", "CIPD", "hr"],
  ["LinkedIn Certified Professional – Recruiter", "LinkedIn", "hr"],
  ["Chartered Accountant (CA)", "ICAI", "finance"],
  ["Certified Management Accountant (CMA US)", "IMA", "finance"],
  ["Chartered Financial Analyst (CFA)", "CFA Institute", "finance"],
  ["Association of Chartered Certified Accountants (ACCA)", "ACCA", "finance"],
  ["Financial Risk Manager (FRM)", "GARP", "finance"],
  ["Certified Supply Chain Professional (CSCP)", "ASCM", "operations"],
  ["Lean Six Sigma Green Belt", "IASSC", "operations"],
  ["Lean Six Sigma Black Belt", "IASSC", "operations"],
  ["Good Clinical Practice (GCP)", "NIDA Clinical Trials Network", "healthcare"],
  ["Certified Professional Coder (CPC)", "AAPC", "healthcare"],
  ["Company Secretary (CS)", "ICSI", "legal"],
  ["Certified Information Privacy Professional/Europe (CIPP/E)", "IAPP", "legal"],
  ["NEBOSH International General Certificate", "NEBOSH", "engineering"],
  ["Certified SolidWorks Associate (CSWA)", "Dassault Systèmes", "engineering"],
  ["Central Teacher Eligibility Test (CTET)", "CBSE", "education"],
  ["Salesforce Certified Administrator", "Salesforce", "sales"],
];
