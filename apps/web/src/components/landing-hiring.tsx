import { Avatar, Badge } from "@/components/ui";

// Welcome page: the five hiring features (Ritwick, 23 Dec 2026). The small previews use made-up people and companies
// and copy the wording members see, so update them when those screens change.

function Example({ children }: { children: React.ReactNode }) {
  return (
    <figure className="mt-auto rounded-lg border border-line bg-canvas p-4 text-sm">
      <figcaption className="mb-2 text-xs text-muted">Example</figcaption>
      {children}
    </figure>
  );
}

function Feature({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-white p-6 ring-1 ring-line">
      <div><h3 className="font-semibold text-brand-800">{title}</h3><p className="mt-1 text-sm text-muted">{text}</p></div>
      <Example>{children}</Example>
    </div>
  );
}

export function HiringFeatures() {
  return (
    <section aria-labelledby="next-role" className="space-y-5">
      <div className="text-center">
        <h2 id="next-role" className="text-2xl font-semibold text-brand-800">Your network, when you want your next role</h2>
        <p className="mt-1 text-muted">People who can vouch for you, and companies that tell you where you stand.</p>
      </div>
      <div className="grid items-center gap-6 rounded-2xl bg-brand-50 p-6 ring-1 ring-brand-100 sm:grid-cols-2 sm:gap-10 sm:p-10">
        <div>
          <h3 className="text-xl font-semibold text-brand-800">Get referred by someone who works there</h3>
          <p className="mt-2 text-muted">Follow someone at the company? Ask them to refer you. The company has confirmed they work there, so the recruiter knows the referral is real.</p>
        </div>
        <figure className="rounded-lg border border-line bg-white p-4 text-sm shadow-sm">
          <figcaption className="mb-2 text-xs text-muted">Example: what the recruiter sees</figcaption>
          <div className="flex items-start gap-3">
            <Avatar name="Meera Joshi" size={36} />
            <div>
              <p className="font-medium">Referred by Meera Joshi</p>
              <p className="text-xs text-muted">Senior Designer, Bluepeak Studio</p>
            </div>
          </div>
          <p className="mt-3 rounded-md bg-canvas px-3 py-2 italic">“We worked together for two years. Arjun is calm under pressure and great with clients.”</p>
        </figure>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Feature title="See who replies before you apply" text="Once enough people have applied, a company hiring on Cohort gets a reply score: how many applicants it answers, and how fast. It can't hide it.">
          <Badge tone="good">Replies quickly</Badge>
          <p className="mt-2">Answers <b>92%</b> of applicants, usually <b>in about 4 days</b>.</p>
        </Feature>
        <Feature title="A reason with every rejection" text="When a company on Cohort turns you down, it has to say why. If you were missing a skill, you see which one.">
          <p><b>Reason:</b> The company was looking for skills it did not find in your application.</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5"><span>Skills to work on:</span><Badge>SQL</Badge></div>
        </Feature>
        <Feature title="Know how well you fit" text="Each job's skills are compared with your profile, so you see what matches and what is missing. Only you can see it.">
          <p className="font-medium">3 of 4 skills match</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["Figma", "User research", "Prototyping"].map((s) => <Badge key={s} tone="good">✓ {s}</Badge>)}
            <span className="rounded-full border border-dashed border-brand-200 bg-white px-2 py-0.5 text-xs font-medium text-brand-700">+ Accessibility</span>
          </div>
        </Feature>
        <Feature title="New jobs, in one daily email" text="When new jobs match your role and city, we email you. One email a day at most, none when nothing is new, and one link to stop.">
          <p className="font-medium">2 new jobs for you</p>
          <ul className="mt-1 text-muted"><li>Product Designer, Pune</li><li>Product Designer, Remote (India)</li></ul>
        </Feature>
      </div>
      <p className="text-center text-xs text-muted">Some jobs on Cohort open on the employer&apos;s own site. Reply scores and rejection reasons cover jobs you apply for on Cohort.</p>
    </section>
  );
}
