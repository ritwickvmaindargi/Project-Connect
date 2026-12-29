import type { Metadata } from "next";

export const metadata: Metadata = { title: "Delete your account · Cohort", description: "How to delete your Cohort account and its data, on the website or in the Android app.", alternates: { canonical: "/delete-account" } };

const EMAIL = "thatritwick@gmail.com"; // same contact as the privacy policy

/** Public page: Google Play needs a web address where people can ask for deletion without the app or signing in (DECISIONS AP7). */
export default function DeleteAccount() {
  return (
    <article className="max-w-3xl space-y-3 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold text-brand-800">Delete your Cohort account</h1>
      <p>You can delete your Cohort account and its data at any time, on procohort.com or in the Cohort Android app. Cohort is run by Mediahoop.</p>
      <h2 className="pt-4 text-lg font-semibold text-brand-800">Delete it yourself</h2>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Log in and open <a href="/settings" className="underline">Settings</a>.</li>
        <li>Go to <b>Your data</b>. Tap <b>Download my data</b> first if you want a copy.</li>
        <li>Tap <b>Delete account</b> and confirm. It is deleted at once and cannot be undone.</li>
      </ol>
      <p>If you are the only Owner of a company page, make someone else an Owner first.</p>
      <h2 className="pt-4 text-lg font-semibold text-brand-800">Ask us to delete it</h2>
      <p>If you cannot log in, email <a href={`mailto:${EMAIL}?subject=Delete%20my%20Cohort%20account`} className="underline">{EMAIL}</a> from the address on your account and ask us to delete it. We will reply within 30 days.</p>
      <h2 className="pt-4 text-lg font-semibold text-brand-800">What is deleted and what stays</h2>
      <p>We delete your profile details, photo, contact details, skills, education, certifications, follows, saved jobs, notifications, personal posts and comments, and the messages you sent. Active applications are withdrawn.</p>
      <p>Some records stay without your contact details, such as past applications held by the hiring company. The <a href="/privacy#keep" className="underline">privacy policy</a> has the full list and how long we keep things.</p>
    </article>
  );
}
