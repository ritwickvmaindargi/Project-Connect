/** Builds sample CV files for the import tests: a LinkedIn "Save to PDF" style profile, a general CV PDF, and a Word CV. */
import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";

export const LINKEDIN_LINES = {
  side: [
    "Contact", "priya.sharma@example.com", "www.linkedin.com/in/priyasharma (LinkedIn)",
    "Top Skills", "Kubernetes", "Terraform", "Python",
    "Languages", "English (Full Professional)",
    "Certifications", "AWS Certified Solutions Architect – Associate", "Certified Kubernetes Administrator (CKA)",
  ],
  main: [
    "Priya Sharma", "Senior DevOps Engineer at Nimbus Cloud | AWS | Kubernetes", "Pune, Maharashtra, India",
    "Summary", "DevOps engineer with 8 years of experience building cloud platforms on AWS and Azure.",
    "Experience",
    "Nimbus Cloud Pvt Ltd", "3 years 4 months",
    "Senior DevOps Engineer", "April 2023 - Present (1 year 9 months)", "Pune, Maharashtra, India",
    "Leading the platform team of 6 engineers.",
    "DevOps Engineer", "September 2021 - March 2023 (1 year 7 months)", "Pune, Maharashtra, India",
    "Built CI/CD pipelines with Jenkins and GitHub Actions.",
    "Infosys", "Systems Engineer", "July 2016 - August 2021 (5 years 2 months)", "Bengaluru, Karnataka, India",
    "Education",
    "Savitribai Phule Pune University", "Bachelor of Engineering - BE, Computer Engineering · (2012 - 2016)",
  ],
};

async function pdf(columns: { x: number; lines: string[] }[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  for (const c of columns) {
    let y = 800;
    for (const l of c.lines) {
      page.drawText(l.replace(/[–·]/g, (m) => (m === "–" ? "-" : "|")), { x: c.x, y, size: 9, font });
      y -= 14;
    }
  }
  return Buffer.from(await doc.save());
}

export const linkedInPdf = () => pdf([{ x: 30, lines: LINKEDIN_LINES.side }, { x: 220, lines: LINKEDIN_LINES.main }]);

export const GENERAL_CV = [
  "Rahul Verma", "Digital Marketing Manager", "rahul.verma@example.com | +91 98765 43210 | Mumbai, India",
  "Professional Summary", "Marketing manager with 6 years in SEO, paid search and content for B2B brands.",
  "Work Experience",
  "Marketing Manager", "Brightleaf Media", "Jan 2021 - Present",
  "Ran SEO and Google Ads for 12 clients.",
  "Digital Marketing Executive", "Acme Retail Ltd", "Jun 2018 - Dec 2020",
  "Marketing Intern, Startup Hub | May 2017 - Aug 2017",
  "Education",
  "MBA in Marketing, Symbiosis Institute of Business Management, 2016 - 2018",
  "B.Com, Mumbai University, 2013 - 2016",
  "Skills", "SEO, Google Ads, Content Marketing, Google Analytics, Excel",
  "Certifications", "Google Ads Search Certification (Mar 2022)", "HubSpot Content Marketing - 2021",
];
export const generalCvPdf = () => pdf([{ x: 40, lines: GENERAL_CV }]);

export async function generalCvDocx() {
  const zip = new JSZip();
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${GENERAL_CV.map((l) => `<w:p><w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer" });
}
