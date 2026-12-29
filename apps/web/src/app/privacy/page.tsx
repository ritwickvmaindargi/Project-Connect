import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy · Cohort" };

// Details only the business owner can supply. Until each one is filled in it shows as a highlighted blank.
const OWNER = {
  legalName: "Mediahoop", // e.g. "Cohort Technologies Private Limited" or the sole proprietor's name
  address: "Siddh Amara, Bavdhan, Pune 411021, Maharashtra, India", // registered postal address in India
  grievanceOfficer: "Ritwick, Founder", // name and designation of the Grievance Officer
  privacyEmail: "thatritwick@gmail.com", // until an official address such as privacy@procohort.com exists
};
const UPDATED = "29 December 2026";

function Blank({ value, label }: { value: string; label: string }) {
  return value ? <>{value}</> : <mark className="rounded bg-amber-100 px-1 text-amber-900">[{label}]</mark>;
}

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return <h2 id={id} className="pt-4 text-lg font-semibold text-brand-800">{children}</h2>;
}

const SECTIONS: [string, string][] = [
  ["who", "Who we are"],
  ["collect", "What we collect"],
  ["use", "Why we use it"],
  ["see", "Who can see what"],
  ["share", "Who we share it with"],
  ["keep", "How long we keep it"],
  ["rights", "Your rights and choices"],
  ["young", "Cohort is for adults only"],
  ["security", "Security and data breaches"],
  ["transfers", "Where your data is stored"],
  ["cookies", "Cookies"],
  ["changes", "Changes to this policy"],
  ["contact", "Contact and grievances"],
];

export default function Privacy() {
  const email = <Blank value={OWNER.privacyEmail} label="privacy contact email" />;
  return (
    <article className="max-w-3xl space-y-3 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold text-brand-800">Privacy policy</h1>
      <p className="text-muted">Last updated {UPDATED}</p>
      <p>
        Cohort is a professional network where people share their work, have their employment history confirmed by the companies they worked for, and apply for jobs. This policy explains, in plain language, what personal data we collect, why, who can see it, and the choices you have. It is written to meet India&apos;s Digital Personal Data Protection Act, 2023 (the &quot;DPDP Act&quot;) and the rules made under it.
      </p>

      <nav aria-label="Contents" className="rounded-md border border-line bg-white p-3">
        <p className="mb-1 font-medium">Contents</p>
        <ol className="list-decimal space-y-0.5 pl-5">
          {SECTIONS.map(([id, label]) => <li key={id}><a href={`#${id}`} className="underline hover:text-brand-700">{label}</a></li>)}
        </ol>
      </nav>

      <H2 id="who">1. Who we are</H2>
      <p>
        Cohort (procohort.com) is run by <Blank value={OWNER.legalName} label="legal name of the business" />, <Blank value={OWNER.address} label="registered address" />. For your personal data we are the &quot;Data Fiduciary&quot; under the DPDP Act: we decide why and how it is used. Where this policy says &quot;we&quot; or &quot;us&quot;, it means this business.
      </p>

      <H2 id="collect">2. What we collect</H2>
      <p>We collect only what you give us, what the service needs to work, and what companies confirm about you:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Account:</b> email address, password (stored only as a one-way hash), or your Google or LinkedIn account ID if you sign in with one of them (from them we receive only your name, email address and profile photo); your confirmation that you are 18 or over, and that you accepted our terms and this policy, with the date.</li>
        <li><b>Profile:</b> name, photo, headline, location, industry and role, summary, skills, education, certifications, career stage (for example Student or Fresher), and an optional phone number.</li>
        <li><b>Work history:</b> the employment entries you add (jobs at companies not on Cohort are shown as Pending verification), the company&apos;s decision to confirm or reject them, and a history of every change. If you verify a work email to join a company page, we keep that work email.</li>
        <li><b>Jobs:</b> your applications, the note you send with them, a copy of your profile at the time you applied, status updates, the reason a company gives if it rejects your application, saved jobs, your Open to work settings, interview invitations and your replies, and when you click to apply on an employer&apos;s own site for a job Cohort lists.</li>
        <li><b>Content and activity:</b> diaries, blogs, achievements, pictures, comments, likes, reshares, people you tag, off-topic flags, follows, blocks, mutes and reports you file.</li>
        <li><b>Profile visits:</b> which member profiles you open and the date of your latest visit to each.</li>
        <li><b>Direct messages</b> you send to people who follow you back.</li>
        <li><b>Recommendations</b> you write, receive or ask for.</li>
        <li><b>Referrals</b> you ask for or give, with the notes you add.</li>
        <li><b>Courses:</b> enrolments, chapter progress, exam attempts and scores, badges and certificates.</li>
        <li><b>Invitations:</b> your personal invite link, and who joined through it or whose link you joined through.</li>
        <li><b>Technical data:</b> a session cookie, your browser&apos;s user-agent, sign-in attempts, and the dates of your activity. We do not use advertising trackers or third-party analytics.</li>
        <li><b>For companies:</b> company name, website, domain, logo, size, address and the people who manage the page and their roles.</li>
      </ul>
      <p>We do not ask for your date of birth, government ID, caste, religion, health or financial details. Please do not post them.</p>

      <H2 id="use">3. Why we use it</H2>
      <p>We use your data only for these purposes, on the basis of the consent you give when you sign up (and can withdraw at any time, see section 7) or where the DPDP Act allows it without consent, for example to comply with law:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>To run your account and show your profile, posts and work history to the people you choose.</li>
        <li>To let companies confirm employment, post jobs, review applications and invite candidates.</li>
        <li>To show your feed, suggest people, companies and courses based on your role and industry, and send the notifications you have turned on.</li>
        <li>To email you new jobs that match the role and city on your profile (and in Open to work, if it is on), at most once a day. Every one of these emails has a link to stop them.</li>
        <li>To show members who viewed their profile.</li>
        <li>To run courses, mark exams and issue certificates that others can check.</li>
        <li>To keep the platform safe: stop spam and abusive language, enforce daily posting limits, handle reports, and prevent misuse of accounts.</li>
        <li>To count totals (for example, how many people joined this month) so we can improve the service. These counts do not identify you.</li>
      </ul>
      <p>We do not sell your personal data, show ads, or use your data to train outside AI models.</p>

      <H2 id="see">4. Who can see what</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Public:</b> your name, photo, headline, confirmed work history, education, certifications, course badges, recommendations you have not hidden, and your posts.</li>
        <li><b>Search engines:</b> your public profile and your own posts can appear on Google and other search engines, unless you turn off <a href="/settings#google" className="underline">Settings → Show my profile on Google</a>. After you turn it off, search engines can take a few days or weeks to remove what they already list. Members who joined before this was added are listed only after they have seen a notice about it.</li>
        <li><b>Private by default:</b> your email address and phone number. A company&apos;s recruiters see them only when you apply to their job or accept their interview invitation.</li>
        <li><b>Open to work</b> is shown only to recruiters at verified companies, and never to your current employer.</li>
        <li><b>Applications</b> are seen only by you and the hiring company&apos;s team. If a colleague referred you, they are told only if you are hired.</li>
        <li><b>Referrals:</b> a request is seen only by you and the person you ask. If they agree, the hiring company&apos;s team sees their name and note on your application.</li>
        <li><b>Profile visits:</b> when you open a member&apos;s profile while signed in, that member sees your name, photo, headline and the date of your latest visit, and you see the same about people who open yours. This cannot be turned off, except that people who have blocked each other do not see each other&apos;s visits. Visits by people who are not signed in are not recorded.</li>
        <li><b>Direct messages</b> are seen only by you and the other person, and by our team if one of you reports a message.</li>
        <li><b>Our team</b> (administrators) can see account and content data when it is needed to verify companies, review reports, and fix problems. Every administrator action is logged.</li>
      </ul>

      <H2 id="share">5. Who we share it with</H2>
      <p>We share personal data only with service providers who help us run Cohort and who act on our instructions (&quot;Data Processors&quot;):</p>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Vercel</b>, which hosts the website.</li>
        <li><b>Render</b>, which runs our application server.</li>
        <li><b>Neon</b>, which hosts our database, including the pictures you upload.</li>
        <li><b>Resend</b>, which sends our emails, such as account verification links, sign-in codes and notifications.</li>
        <li><b>Google</b>, only if you choose to sign in with Google.</li>
        <li><b>LinkedIn</b>, only if you choose to sign in with LinkedIn.</li>
      </ul>
      <p>We may also disclose data when the law requires it (for example, a valid order from a court or government authority), or to protect people from harm. If the business is sold or merged, your data would move to the new owner under this policy, and we would tell you first.</p>

      <H2 id="keep">6. How long we keep it</H2>
      <ul className="list-disc space-y-1 pl-5">
        <li>We keep your data while your account is open.</li>
        <li>Profile visits are deleted 90 days after your latest visit to that profile.</li>
        <li>When you delete your account we remove your profile details, photo, contact details, skills, education, certifications, follows, profile visits, likes, saved jobs, notifications, personal posts and comments, and the direct messages you sent. Your active applications are withdrawn and your invite link stops working.</li>
        <li>Some records stay, without your contact details: past applications remain with the hiring company as &quot;Deleted user&quot;; blogs you wrote for a company stay on that company&apos;s page; recommendations you wrote stay with the person you wrote them for, unless they hide them; and our audit log keeps a record of the deletion and of changes to employment entries, to prevent fraud.</li>
        <li>We may keep data longer where the law requires it, and then delete it.</li>
      </ul>

      <H2 id="rights">7. Your rights and choices</H2>
      <p>Under the DPDP Act you have the right to:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Access</b> your data: use <a href="/settings" className="underline">Settings → Download my data</a> to get a copy of everything we hold about you.</li>
        <li><b>Correct and update</b> it: edit your profile at any time. A company-confirmed employment entry can be changed by asking the company again.</li>
        <li><b>Erase</b> it and <b>withdraw consent</b>: use <a href="/settings" className="underline">Settings → Delete my account</a>. Withdrawing consent does not affect what we did before you withdrew it.</li>
        <li><b>Control notifications</b>, mute topics, block people and turn off Open to work in Settings.</li>
        <li><b>Stay off search engines</b>: turn off <a href="/settings#google" className="underline">Settings → Show my profile on Google</a>.</li>
        <li><b>Nominate</b> someone to use these rights for you if you die or become unable to: email us at {email}.</li>
        <li><b>Complain</b> to our Grievance Officer (section 13) and, if you are not satisfied, to the Data Protection Board of India.</li>
      </ul>
      <p>You can also email {email} with any request. We will reply within 30 days, and resolve grievances within the 90 days the DPDP rules allow.</p>

      <H2 id="young">8. Cohort is for adults only</H2>
      <p>
        You must be 18 or over to use Cohort, and you confirm this when you sign up. Under the DPDP Act, anyone under 18 is a child, and we do not knowingly collect children&apos;s data. If we learn that an account belongs to someone under 18, we will delete it and its data. If you believe a child is using Cohort, email us at {email}.
      </p>

      <H2 id="security">9. Security and data breaches</H2>
      <p>
        We protect your data with encrypted connections (HTTPS), hashed passwords, one-time codes that expire, locking after repeated failed sign-ins, protection against cross-site requests, role-based access for company teams and our staff, and an audit log of sensitive actions. No system is perfectly secure. If a personal data breach happens, we will inform the Data Protection Board of India and tell the affected members without delay, explaining what happened, what it means for them, and what they can do.
      </p>

      <H2 id="transfers">10. Where your data is stored</H2>
      <p>
        Our service providers may store and process your data on servers outside India. We transfer data only to countries the Government of India has not restricted, and only to providers who protect it at least as well as this policy requires.
      </p>

      <H2 id="cookies">11. Cookies</H2>
      <p>
        We use one essential cookie to keep you signed in. It is needed for the service to work and is removed when you sign out. We do not use advertising or tracking cookies.
      </p>

      <H2 id="changes">12. Changes to this policy</H2>
      <p>
        If we change this policy, we will update the date at the top. If a change affects how we use your data, we will tell you in the app or by email before it takes effect, and ask for your consent again where the law requires it.
      </p>

      <H2 id="contact">13. Contact and grievances</H2>
      <p>
        Grievance Officer: <Blank value={OWNER.grievanceOfficer} label="name and designation of the Grievance Officer" /><br />
        Email: {email}<br />
        Post: <Blank value={OWNER.legalName} label="legal name of the business" />, <Blank value={OWNER.address} label="registered address" />
      </p>
      <p>
        If you are not satisfied with our response, you may complain to the Data Protection Board of India.
      </p>
    </article>
  );
}
