import type { Metadata } from "next";
import { LIMITS } from "@connect/shared";

export const metadata: Metadata = { title: "Terms of use · Cohort" };

const OWNER = {
  legalName: "Mediahoop",
  address: "Siddh Amara, Bavdhan, Pune 411021, Maharashtra, India",
  grievanceOfficer: "Ritwick, Founder",
  email: "thatritwick@gmail.com",
};
const UPDATED = "21 December 2026";

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return <h2 id={id} className="pt-4 text-lg font-semibold text-brand-800">{children}</h2>;
}

const SECTIONS: [string, string][] = [
  ["about", "About these terms"],
  ["eligibility", "Who can use Cohort"],
  ["account", "Your account"],
  ["profile", "Your profile and work history"],
  ["companies", "Companies, agencies and their teams"],
  ["content", "Posting on Cohort"],
  ["community", "Community rules"],
  ["jobs", "Jobs and applications"],
  ["listed", "Jobs listed by Cohort"],
  ["recruiters", "Finding candidates and interview invitations"],
  ["messages", "Messages, recommendations and invitations"],
  ["courses", "Courses, exams, badges and certificates"],
  ["ip", "Your content and our rights"],
  ["moderation", "Reports, moderation and suspension"],
  ["ending", "Leaving Cohort"],
  ["disclaimers", "Disclaimers"],
  ["liability", "Limits on our liability"],
  ["indemnity", "Your responsibility to us"],
  ["law", "Governing law and disputes"],
  ["changes", "Changes to Cohort and these terms"],
  ["contact", "Contact and grievances"],
];

export default function Terms() {
  const email = <a href={`mailto:${OWNER.email}`} className="underline">{OWNER.email}</a>;
  return (
    <article className="max-w-3xl space-y-3 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold text-brand-800">Terms of use</h1>
      <p className="text-muted">Last updated {UPDATED}</p>
      <p>
        Welcome to Cohort, a professional network where people share their work, have their employment history confirmed by the companies they worked for, learn, and find jobs. These terms are an agreement between you and {OWNER.legalName}, {OWNER.address} (&quot;Cohort&quot;, &quot;we&quot;, &quot;us&quot;). Please read them together with our <a href="/privacy" className="underline">privacy policy</a>, which explains how we handle your personal data.
      </p>

      <nav aria-label="Contents" className="rounded-md border border-line bg-white p-3">
        <p className="mb-1 font-medium">Contents</p>
        <ol className="list-decimal space-y-0.5 pl-5 sm:columns-2">
          {SECTIONS.map(([id, label]) => <li key={id}><a href={`#${id}`} className="underline hover:text-brand-700">{label}</a></li>)}
        </ol>
      </nav>

      <H2 id="about">1. About these terms</H2>
      <p>
        By creating an account, or by using Cohort without one (for example, reading public profiles, posts or jobs), you agree to these terms. If you use Cohort on behalf of a company or agency, you also agree to them for that organisation and confirm that you are allowed to. If you do not agree, please do not use Cohort. These terms are an electronic record under the Information Technology Act, 2000 and need no signature.
      </p>

      <H2 id="eligibility">2. Who can use Cohort</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>You must be <b>{LIMITS.minAge} or over</b>. You confirm this when you sign up. If we learn that an account belongs to someone under {LIMITS.minAge}, we will close it and delete its data.</li>
        <li>Cohort is for individuals: working professionals, freshers and students. Each person may have only one personal account.</li>
        <li>Freelancer accounts and individual recruiter accounts are not supported. Recruiters take part as members of a verified company or agency.</li>
        <li>You may not use Cohort if we have previously suspended or removed your account, or if the law prevents you from using it.</li>
      </ul>

      <H2 id="account">3. Your account</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Give us accurate information, including your real name, and keep it up to date.</li>
        <li>Keep your password safe and do not share your account. You are responsible for what happens under your account. Tell us at once at {email} if you think someone else has used it.</li>
        <li>Some features need a verified email address. A work email you verify must be one you are authorised to use.</li>
        <li>You may not buy, sell, rent or transfer an account, or create accounts by automated means.</li>
      </ul>

      <H2 id="profile">4. Your profile and work history</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Everything on your profile must be true. Do not claim jobs, titles, dates, education or certifications you do not hold.</li>
        <li>An employment entry shows as confirmed only after the company you name confirms it. A company may confirm, correct or reject an entry, and each change is recorded. If a company does not respond in time the entry stays unconfirmed. You may resubmit a rejected entry a limited number of times.</li>
        <li>Freshers and students cannot add work experience until they have it.</li>
        <li>Confirmations come from the companies, not from Cohort. We do not guarantee that any confirmation is correct (see section 16).</li>
      </ul>

      <H2 id="companies">5. Companies, agencies and their teams</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>A company or agency page may only be created by a current employee who is authorised to act for it. The person who proves control of the company&apos;s email domain becomes its first Owner.</li>
        <li>Owners and Admins decide who joins the company&apos;s team and in which role (Owner, Admin, Recruiter or Content Editor), and are responsible for what their team does on Cohort.</li>
        <li>Companies must answer employment requests honestly and promptly. Confirming employment that did not happen, or refusing true employment in bad faith, breaks these terms.</li>
        <li>Company verification is a check that the page is genuinely linked to the organisation. It is not an endorsement of the organisation, its jobs or its practices.</li>
        <li>Agencies may name the clients they hire for only if those clients have agreed.</li>
      </ul>

      <H2 id="content">6. Posting on Cohort</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Cohort is a calm, text-first network. Each person may publish up to <b>{LIMITS.dailyDiaries} posts a day</b> (diaries and reshares count), and each company up to {LIMITS.dailyCompanyPosts} posts a day. A &quot;day&quot; is a calendar day in India time.</li>
        <li>Every post sits under an industry and topic. Keep it on topic. Readers can flag a post as off-topic; if {LIMITS.offTopicFlagThreshold} readers flag it, it leaves that topic.</li>
        <li>Posts and comments can be edited for {LIMITS.editWindowMinutes} minutes after publishing. You can delete your own content at any time.</li>
        <li>Automated filters block abusive language, spam and some links before a post is published. Filters are imperfect; passing them does not mean a post follows these terms.</li>
        <li>Only tag people who are your colleagues or who follow you, as the app allows, and remove a tag when asked. Only upload pictures you have the right to share and that the people shown would be comfortable with.</li>
        <li>Certifications and achievements you add may be shared to your followers&apos; feeds as the app describes.</li>
      </ul>

      <H2 id="community">7. Community rules</H2>
      <p>You must not post, send or do anything on Cohort that:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>harasses, bullies, threatens or intimidates anyone, or discriminates on the basis of caste, religion, gender, sexual orientation, disability, age, race, region or any similar ground;</li>
        <li>is defamatory, obscene, pornographic, invasive of another&apos;s privacy, or promotes violence, self-harm or illegal activity;</li>
        <li>is false or misleading, including fake jobs, fake companies, fake reviews or impersonating any person or organisation;</li>
        <li>is spam, chain messages, unsolicited advertising, pyramid or multi-level marketing schemes, or asks people to pay to get a job;</li>
        <li>infringes anyone&apos;s copyright, trademark, trade secrets or other rights, or shares confidential information of an employer you are not allowed to share;</li>
        <li>shares another person&apos;s personal data (such as phone numbers, addresses or ID numbers) without their permission;</li>
        <li>contains viruses or harmful code, or tries to break, overload, probe or get around Cohort&apos;s security, limits or filters;</li>
        <li>scrapes, copies or collects data from Cohort by bots, crawlers or other automated means, or uses it to build a competing database;</li>
        <li>breaks any law in force in India, including the content the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 forbid, or threatens the unity, integrity, defence, security or sovereignty of India, friendly relations with other countries or public order.</li>
      </ul>

      <H2 id="jobs">8. Jobs and applications</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Only verified companies and agencies may publish jobs. A job must be real and currently open, show its salary range and visa details as the form requires, and describe the work honestly. No job may charge candidates a fee.</li>
        <li>A job may name up to {LIMITS.requiredCertsMax} must-have certifications; only people with them on their profile can apply. Jobs close automatically after {LIMITS.jobAutoCloseDays} days unless the company closes them earlier.</li>
        <li>When you apply, the hiring company&apos;s team sees your profile, your note, and your email and phone number. Each application shows its status to you. If the company does not move it forward within {LIMITS.applicationExpiryDays} days it expires, and we tell you.</li>
        <li>Companies must use applicants&apos; data only to consider them for that job and must handle it lawfully.</li>
        <li>Cohort is not an employer, recruiter or placement agency and is not a party to any hiring decision, offer or employment contract. Companies alone decide whom to interview and hire.</li>
      </ul>

      <H2 id="listed">9. Jobs listed by Cohort</H2>
      <p>
        Some jobs are tagged as listed by Cohort. We add these from employers&apos; own public job postings so members can discover them. For these jobs you apply on the employer&apos;s own website, under that employer&apos;s terms and privacy policy; Cohort does not receive or pass on your application. We try to keep these listings accurate and to remove them once closed, but we do not represent the employer and cannot promise that a listed job is still open or that its details are complete.
      </p>

      <H2 id="recruiters">10. Finding candidates and interview invitations</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Members who turn on Open to work can be found by recruiters, Admins and Owners of verified companies. They are never shown to their current employer.</li>
        <li>Each recruiter may send up to {LIMITS.invitesPerDay} interview invitations a day. An unanswered invitation lapses after {LIMITS.inviteExpiryDays} days, and after a member declines, the same company must wait {LIMITS.reinviteAfterDays} days before inviting them again.</li>
        <li>If you accept an invitation, the company sees your email and phone number. Invitations must be for genuine roles and must not be used for marketing or to sell anything.</li>
      </ul>

      <H2 id="messages">11. Messages, recommendations and invitations</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Direct messages are only possible between people who follow each other. Do not use them for spam, sales or anything the community rules forbid. Sending is rate-limited, and filters may block abusive messages.</li>
        <li>Recommendations must be honest and based on real work together. You may hide recommendations you receive.</li>
        <li>Refer only people you can honestly vouch for. A referral does not guarantee an interview or a job, and you may not charge or pay for one on Cohort.</li>
        <li>Your personal invite link is for inviting people you know. Do not post it in bulk or offer anything in exchange for sign-ups.</li>
      </ul>

      <H2 id="courses">12. Courses, exams, badges and certificates</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Cohort offers its own courses. Some are free and some have a price, shown in Indian rupees on the course page before you enrol. Companies cannot buy courses.</li>
        <li>After enrolling you have {LIMITS.courseFinishMonths} months to finish the chapters, and then {LIMITS.courseExamWindowMonths} months to pass the timed exam. Your enrolment includes {LIMITS.courseAttemptsIncluded} exam attempts, with at least {LIMITS.courseRetakeWaitHours} hours between attempts. Further attempts come in packs of {LIMITS.courseRetakePackAttempts}, priced at {LIMITS.courseRetakePackPercent}% of the course price.</li>
        <li>Exams are timed and marked by Cohort&apos;s servers. You must take them yourself, without help from anyone else, and must not copy, share or publish exam questions or answers.</li>
        <li>Passing earns a badge and a certificate that anyone can check on Cohort. Badges expire {LIMITS.courseBadgeYears} years after they are earned; you can renew one for {LIMITS.courseRenewalPercent}% of the course price.</li>
        <li>We may revoke a badge or certificate earned by cheating or by breaking these terms, and we will tell you why.</li>
        <li>Payment: when paid courses become available, payments will be handled by a payment provider we name at checkout. Course fees are not refundable once you have enrolled, except where the law requires a refund or where the course page says otherwise. If we withdraw a paid course before you can finish it, we will refund you or offer an equivalent course.</li>
        <li>A course, badge or certificate shows that you passed a Cohort exam. It is not a government-recognised qualification and does not guarantee a job.</li>
      </ul>

      <H2 id="ip">13. Your content and our rights</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>You keep ownership of what you post. You give Cohort a non-exclusive, worldwide, royalty-free licence to host, store, copy, display, format (for example, resize images) and distribute it, only to run, show and improve Cohort and as your settings allow. This licence ends when you delete the content or your account, except for copies others have reshared, content kept as section 15 describes, and backups that are deleted on their normal schedule.</li>
        <li>You are responsible for your content and confirm you have the rights to share it.</li>
        <li>Cohort&apos;s name, logo, design, software, courses and exam questions belong to {OWNER.legalName} or its licensors. You may not copy, sell or reuse them without our written permission, except to share links and your own badges and certificates.</li>
        <li>If you think content on Cohort infringes your rights, email {email} with details and we will act on valid notices.</li>
        <li>If you send us feedback or ideas, we may use them without owing you anything.</li>
      </ul>

      <H2 id="moderation">14. Reports, moderation and suspension</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Any member can report a post, comment, message, profile, company or job. You can also block or mute people and topics.</li>
        <li>We may remove or hide content, limit features, or suspend or close an account or company page that breaks these terms or the law, harms other members, or exposes Cohort to legal risk. Where we can, we will tell you why and let you respond.</li>
        <li>As an intermediary under Indian law, we act on valid orders from courts and government authorities, and on complaints received through our Grievance Officer, within the time the law sets.</li>
        <li>We are not obliged to review content before it appears, and we are not responsible for content posted by others.</li>
      </ul>

      <H2 id="ending">15. Leaving Cohort</H2>
      <p>
        You can delete your account at any time from <a href="/settings" className="underline">Settings</a>. Before deleting, you can download a copy of your data there. If you are the only Owner of a company page, you must hand ownership to someone else first. What is removed and what stays (for example, past applications held by companies without your contact details) is explained in our <a href="/privacy#keep" className="underline">privacy policy</a>. Sections 13, 16 to 19 and any amounts you owe survive after your account ends.
      </p>

      <H2 id="disclaimers">16. Disclaimers</H2>
      <p>
        Cohort is provided &quot;as is&quot; and &quot;as available&quot;. We work hard to keep it running and accurate, but we do not promise that it will always be available, secure or free of errors. We do not verify, and are not responsible for, what members and companies say, including profiles, employment confirmations, recommendations, posts, jobs, salaries and hiring decisions. We do not guarantee that you will get a job, an interview, a candidate or any particular result. Links to other websites, including employers&apos; sites, are provided for convenience; we do not control them.
      </p>

      <H2 id="liability">17. Limits on our liability</H2>
      <p>
        To the extent the law allows, {OWNER.legalName} is not liable for any indirect, incidental, special or consequential loss, or for loss of profits, income, job opportunities, data or goodwill, arising from your use of Cohort or from anything another member or company does. Our total liability to you for any claim relating to Cohort is limited to the greater of the amount you paid us in the 12 months before the claim and ₹1,000. Nothing in these terms limits liability that cannot be limited by law, or your rights under the Consumer Protection Act, 2019.
      </p>

      <H2 id="indemnity">18. Your responsibility to us</H2>
      <p>
        If someone makes a claim against us because of content you posted, how you used Cohort, or your breach of these terms or the law, you agree to compensate us for the reasonable losses and costs that result, to the extent the law allows.
      </p>

      <H2 id="law">19. Governing law and disputes</H2>
      <p>
        These terms are governed by the laws of India. Please contact us first so we can try to resolve any problem informally. If that fails, the courts at Pune, Maharashtra have exclusive jurisdiction, subject to any right you have as a consumer to bring a complaint before a consumer forum where you live.
      </p>

      <H2 id="changes">20. Changes to Cohort and these terms</H2>
      <p>
        We may change, add or remove features. We may update these terms when Cohort or the law changes; we will change the date at the top and, for important changes, tell you in the app or by email before they take effect. If you keep using Cohort after that, the new terms apply. If you do not agree, you can delete your account.
      </p>
      <p>
        If any part of these terms cannot be enforced, the rest still applies. If we do not enforce a term straight away, we have not given up our right to do so later. You may not transfer your rights under these terms; we may transfer ours if the business is sold or reorganised, and we will tell you.
      </p>

      <H2 id="contact">21. Contact and grievances</H2>
      <p>
        Grievance Officer: {OWNER.grievanceOfficer}<br />
        Email: {email}<br />
        Post: {OWNER.legalName}, {OWNER.address}
      </p>
      <p>
        We will acknowledge a complaint within 24 hours and aim to resolve it within 15 days, or sooner where the law requires.
      </p>
    </article>
  );
}
