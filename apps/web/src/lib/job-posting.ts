import { salaryText } from "./api";
import { clip } from "./public-page";

const countryName = (code: string) => new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
const isPlace = (l: any) => l.country && l.country !== "ZZ" && !l.name.startsWith("Remote");
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const jobCompany = (j: any): string => j.employerName ?? j.company.name;
export const jobTitle = (j: any) => `${j.title} at ${jobCompany(j)}${j.locations[0] ? `, ${j.locations[0].name}` : ""}`;
export const jobSummary = (j: any) => clip([
  `${jobCompany(j)} is hiring a ${j.title}${j.locations.length ? ` in ${j.locations.slice(0, 3).map((l: any) => l.name).join(", ")}` : ""}.`,
  `${j.experience.min}–${j.experience.max} years' experience.`, j.salary.min != null ? `${salaryText(j.salary)}.` : "", j.description,
].filter(Boolean).join(" "));

/**
 * Google's job label (GS3): only jobs a company posted on Cohort itself, while they are open. Jobs read from other career sites
 * are left out, because visitors see only the start of the ad and the employer has not asked Cohort to post it.
 */
export function jobPosting(j: any): Record<string, unknown> | null {
  if (j.listedByPlatform || j.status !== "open" || !j.company.verified) return null;
  const places = j.locations.filter(isPlace);
  const remote = j.workMode === "remote";
  const countries = [...new Set<string>(places.map((l: any) => l.country))];
  if (!places.length && !remote) return null;
  if (remote && !countries.length) countries.push("IN");
  return {
    "@type": "JobPosting",
    title: j.title,
    description: j.description.split(/\n{2,}/).map((p: string) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join(""),
    identifier: { "@type": "PropertyValue", name: "Cohort", value: j.id },
    datePosted: j.publishedAt, ...(j.expiresAt ? { validThrough: j.expiresAt } : {}),
    employmentType: { full_time: "FULL_TIME", contract: "CONTRACTOR", intern: "INTERN" }[j.employmentType as string],
    hiringOrganization: j.hiringType === "on_behalf_of_client"
      ? { "@type": "Organization", name: j.clientName ?? "confidential" }
      : { "@type": "Organization", name: j.company.name },
    ...(places.length ? { jobLocation: places.map((l: any) => ({ "@type": "Place", address: { "@type": "PostalAddress", addressLocality: l.name, ...(l.state ? { addressRegion: l.state } : {}), addressCountry: l.country } })) } : {}),
    ...(remote ? { jobLocationType: "TELECOMMUTE", applicantLocationRequirements: countries.map((c) => ({ "@type": "Country", name: countryName(c) })) } : {}),
    ...(j.salary.min != null ? { baseSalary: { "@type": "MonetaryAmount", currency: j.salary.currency, value: { "@type": "QuantitativeValue", minValue: j.salary.min, maxValue: j.salary.max, unitText: j.salary.period.toUpperCase() } } } : {}),
    experienceRequirements: { "@type": "OccupationalExperienceRequirements", monthsOfExperience: j.experience.min * 12 },
    ...(j.skills.length ? { skills: j.skills.map((s: any) => s.name).join(", ") } : {}),
    totalJobOpenings: j.openings,
  };
}
