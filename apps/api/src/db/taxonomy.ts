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
export const TOPICS = [
  "Career growth", "Interviews", "Workplace", "Learning", "Leadership", "Remote work", "Engineering", "Product", "Design", "Data",
  "Cloud and DevOps", "Security", "Digital marketing", "Brand and content", "Growth", "Freshers",
];
export const LOCATIONS: [string, string | null, string][] = [
  ["Bengaluru", "Karnataka", "IN"], ["Mumbai", "Maharashtra", "IN"], ["Pune", "Maharashtra", "IN"], ["Hyderabad", "Telangana", "IN"],
  ["Chennai", "Tamil Nadu", "IN"], ["Delhi", "Delhi", "IN"], ["Gurugram", "Haryana", "IN"], ["Noida", "Uttar Pradesh", "IN"],
  ["Kolkata", "West Bengal", "IN"], ["Ahmedabad", "Gujarat", "IN"], ["Kochi", "Kerala", "IN"], ["Thiruvananthapuram", "Kerala", "IN"],
  ["Coimbatore", "Tamil Nadu", "IN"], ["Jaipur", "Rajasthan", "IN"], ["Chandigarh", "Chandigarh", "IN"], ["Indore", "Madhya Pradesh", "IN"],
  ["Bhubaneswar", "Odisha", "IN"], ["Remote (India)", null, "IN"],
  ["Singapore", null, "SG"], ["Dubai", null, "AE"], ["London", null, "GB"], ["Berlin", null, "DE"], ["New York", null, "US"],
  ["San Francisco", null, "US"], ["Toronto", null, "CA"], ["Sydney", null, "AU"], ["Remote (Worldwide)", null, "ZZ"],
];
