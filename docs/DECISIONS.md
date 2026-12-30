# Decisions and assumptions

Status of the open items in docs/BRD.md section 13, plus choices made while building Phases 0, 1 and 2.
Items marked **Guess** were not in the BRD and need the product owner's confirmation.

## Stack (BRD s.10)

| Area | Choice | Notes |
|---|---|---|
| Monorepo | pnpm workspaces: `apps/api`, `apps/web`, `packages/shared` | The Android app is `apps/android` (AP1). |
| API | Node 22, TypeScript, Fastify 5 | Zod schemas in `packages/shared` validate requests and generate the OpenAPI contract (`docs/openapi.json`, live at `/docs`). |
| Database | PostgreSQL 16, plain SQL migrations, `postgres` (postgres.js) client | No ORM: queries are explicit SQL; full-text and trigram search for MVP (SRCH). |
| Queues, rate limits | Redis: BullMQ for scheduled sweeps, `@fastify/rate-limit` store | Both fall back to in-process when `REDIS_URL` is empty; the API then runs the sweeps itself (TT1). |
| Auth | Email + password (argon2id), Google ID token; opaque server-side sessions | Cookie `sid` (httpOnly, SameSite=Lax) for web plus CSRF header; `Authorization: Bearer` for mobile. |
| Email | Nodemailer over SMTP; without `SMTP_URL` emails go to the `dev_outbox` table | Pick a transactional provider before launch. |
| Web | Next.js 16 (App Router), React 19, Tailwind 4 | Browser calls the API via `/api/*` rewrite so cookies stay first-party. |
| Mobile | Android app that opens the website (AP1-AP8); no iPhone app yet | Push notifications not built. |

## BRD open items (s.13)

| # | Item | Status in the build |
|---|---|---|
| A1 | Jobs auto-close after 60 days unless renewed | **Confirmed** by Ritwick (17 Dec). Built as written (`jobs.expires_at`, Renew button, nightly sweep). |
| A2 | Shortlisted / Interview restart the 30-day timer | **Confirmed** (17 Dec). Built as written. |
| A3 | Agencies label jobs Direct / On behalf of client; ~~agencies manually reviewed~~ | **Changed** (17 Dec): no manual review. Agencies are verified by the work-email code like any company; any agency that was Under review was verified by migration 006. An agency job On behalf of a client can tag the client's company page (see V1). |
| A4 | Max salary ≤ 2 × min | **Confirmed** (17 Dec). Built, configurable via `SALARY_MAX_RATIO`. |
| A5 | Posting limits | **Changed** (17 Dec): 2 diaries a day per person (R4) and 2 feed posts a day per company (blogs and team photos; was 3). Day and counting rules in P3. |
| A6 | Minimum age 16 | **Changed** (17 Dec, was 18). Sign-up checkbox "I am 16 or over"; new consent records use kind `age16` (older ones keep `age18`). **21 Dec:** applying for jobs needs 18 or over (see AG1-AG5). |
| A7 | Recruiters see the applicant's latest profile | **Changed** (17 Dec, was a snapshot at apply time). The applicant page and applicant list read the live profile. The snapshot is still stored as a record of what was sent, but is not shown. Contact sharing is unchanged (D8). |
| A8 | Product name, topics, roles, skills | **Confirmed** as is (17 Dec). **Placeholder**: "Connect"; starter lists in `apps/api/src/db/taxonomy.ts`, editable in the admin console. |
| A9 | Who staffs moderation | Open. Platform roles exist (Moderator, Admin); seed creates `admin@connect.local` in dev only. |

## Guesses made during the build

- **D1 Founding Owner.** The person who creates a company enters their own title and start date. When they confirm the work-email code on the company domain, the company is verified and their own entry is verified "via work email" (no other approver exists yet).
- **D2 Company roles need two proofs.** A verified current employment entry and a confirmed work email on the company domain. "Join a company" (COM-04) = add an employment entry there; Admins then grant roles.
- **D3 Leaving a company ends company roles**, except the last Owner, who stays until ownership is transferred (logged in the audit trail).
- **D4 Self-approval is blocked**: an Admin cannot decide on their own entry (except D1).
- **D5 Declined corrections**: if an employee declines a company's proposed correction, the entry stays pending and returns to the company's queue; the 14-day clock keeps running.
- **D6 Disputed exits**: the company either keeps the exit (Approve) or withdraws it (Reject, entry becomes current again). No platform arbitration yet.
- **D7 Unverified companies**: employees can still add entries; they time out to Not verified by company after 14 days if the company never verifies.
- **D8 Contact sharing on apply**: applying shares the applicant's email and phone with the hiring company's Recruiters and above, on the application page (A7: from the latest profile). Elsewhere contact details stay private (EMP-08).
- **D9 Members cannot apply to their own company's jobs.** Applying to your current employer through another company's (agency) job is allowed.
- **D10 Open to work visibility**: visible to Recruiter/Admin/Owner members of any *verified* company, except anyone who is a member of, or currently employed at, one of the person's current employers.
- **D11 Auto-closed jobs** move active applications to Position finalized.
- **D12 Notifications**: in-app for every event; email on by default for workflow events, off for new followers. Push is stored as a preference only until mobile ships. Email digest (APP-07 option) is not built yet: emails are per event.
- **D13 Account deletion** anonymises the user, withdraws active applications, strips contact details from application snapshots (and recruiters no longer see them on the live profile), and is blocked while the user is a company's only Owner.

## Not in this build (Phase 1 gaps to schedule)

- Avatar and logo upload (needs S3-compatible storage; fields exist).
- Two-factor authentication (ACC-05, Should).
- Invite a company that is not on the platform (COM-08, Should).
- Email digest for application notifications (APP-07 option).
- Automated text filters / spam detection beyond rate limits (MOD-02/04).
- Metrics dashboard (ADM-04, Should).
- Mobile apps and push (planned right after Phase 1 web).

## Phase 2 (content) guesses

- **P1 Blog format and images.** Blog bodies are Markdown (headings, lists, links, bold, inline images), rendered without raw HTML; links and images must be http(s), images https. There is no image upload yet (no S3-compatible storage), so the cover image and inline images are https links. The cover is optional for now. Upload arrives with team photos in Phase 3.
- **P2 Who posts for a company.** Owners, Admins and Content Editors can write, publish, edit and delete blogs and comment as the company. Recruiters cannot. The company must be verified to publish (COM-03); unverified companies can keep drafts.
- **P3 "Per day".** A calendar day in India time (Asia/Kolkata). Deleted posts still count, so post-delete-repost cannot get around the limit. Achievement posts do not count toward the diary limit. Only published blogs count toward the company limit (drafts do not); job postings never count (POST-05).
- **P4 Edit window for blogs.** The 15-minute window (POST-06) applies to published blogs too. Drafts can be edited any time with no Edited marker.
- **P5 No links in diaries.** Rejected when the text contains `http(s)://`, `www.`, or a bare domain with a common ending (`.com`, `.in`, `.io`, ...). `Node.js`-style words are allowed.
- **P6 Two-level comments.** Replying to a reply attaches to the same top-level comment. A deleted comment stays as "This comment was deleted" only while it has replies.
- **P7 Likes are personal.** People like as themselves, never as a company. Likes on comments do not notify.
- **P8 Notifications.** New events: `post_commented`, `comment_replied`, `post_liked`. In-app on, email off by default. The person who wrote a company blog is the one notified.
- **P9 Visibility.** Single posts and post search are public by link; feeds need sign-in. A person who blocked you: you cannot see, like or comment on their posts. Muted accounts and muted topics are hidden from feeds (still reachable by link and search).
- **P10 Account deletion.** Personal diaries, achievements and comments are deleted, likes removed. Blogs written for a company stay with the company.
- **P11 Job cards.** The Following feed shows a card when a followed company publishes a job, while the job is open. Explore shows posts only.
- **P12 Achievement topic.** Achievement posts have no topic, so they show under Explore only when no topic filter is set.

## Not in Phase 2 (to schedule)

- Image upload for blogs (with team photos, Phase 3).
- Automated text filters on posts and comments (MOD-02) beyond the link rule and rate limits.
- Mobile apps for Phase 2 screens (same API).

## Phase 3 guesses

- **Q1 Image storage.** Uploaded images (profile pictures, logos, team photos, blog images) are stored in Postgres (`media` table) so the free demo needs no extra storage account. Each image is checked, rotated, resized and re-encoded to WebP on upload (pictures 400×400, photos up to 1600 px), which strips EXIF and GPS data. Served at `/api/media/<id>` with a one-year cache. The browser shrinks photos before upload. Unused uploads are deleted after a day. Move to S3-compatible storage when traffic grows. Automated image moderation (MOD-02) is not built: it needs an outside service.
- **Q2 Team photos.** Owners, Admins and Content Editors post them for a verified company; they count toward the company's 2 posts a day. They have no topic. The caption can be edited for 15 minutes; photos cannot be changed after posting.
- **Q3 Who can be tagged.** Verified current employees (verified, current employment entry with no finished exit). Removing your own tag hides it for everyone; the company cannot re-add it to the same post.
- **Q4 Off-topic flags.** Any signed-in, verified reader can flag a post that has a topic (diaries and blogs) as not about that topic, once, and can take the flag back. Authors cannot flag their own posts. At 20 flags (was 3; changed by Ritwick 17 Dec) for the current topic the post leaves that topic (Explore topic filter and post search by topic) but stays in the general feed and by link, with a label; the author is notified. Moderators see an Off-topic queue and either keep the post in its topic (later flags no longer move it) or confirm it. Changing the topic clears the flags' effect.
- **Q5 Certifications auto-post.** Every new certification is posted to the feed as an Achievement straight away, with an optional note. Education keeps the optional Share to feed. The author can delete the post. Unverified emails cannot post, so the certification is saved without a post.
- **Q6 Certification list.** A starter list of 30 common IT and Marketing certifications, editable by admins (Lists > Certifications). People pick from it, or type another; typed names that exactly match a list entry are linked automatically.
- **Q7 Must-have certifications.** A job can name up to 2 from the list. Applicants need a matching, unexpired certification on their profile; otherwise Apply is blocked with a message naming what is missing. Changing them on an open job applies to new applications only. Certifications are self-declared, so this is a filter, not a proof.
- **Q8 Saved jobs.** Private to the person. Closed jobs stay in the list, marked, until removed.
- **Q9 Follow suggestions.** People: 3 points per shared company (current or past, not rejected), 2 for the same primary role, 1 for the same industry; top 8, excluding people already followed or blocked either way. Companies: verified companies you worked at, then same industry, then where people you follow work.
- **Q10 Partial job edits.** Fixed: editing one field of a job no longer resets skills, openings, currency and pay period to their defaults.

## Not in Phase 3 (to schedule)

- Metrics dashboard (ADM-04) and preparation for more industries (BRD Phase 3 items not in Ritwick's list).
- Automated image moderation; moving images to S3-compatible storage.

## Post filters and daily limit (16 Dec 2026)

Ritwick asked for automated filters for bad language and spam in posts, and a limit of two user posts a day. Guesses are marked.

- **R1 Text filters (MOD-02).** Every diary, comment, achievement note, team-photo caption and company blog (title and body) is checked when written or edited. Two checks: bad language (English swear words and slurs, common Hindi/Hinglish abuse in Latin letters; catches capitals, leetspeak, stretched, spaced and masked spellings, while words like class, Scunthorpe or assessment pass) and spam (phone numbers anywhere; email addresses outside company blogs; all capitals; walls of one character or word; money-making, fake-job, lottery and "follow me / DM me" lures, which add up so a single phrase such as "registration fee" in a scam warning still goes through). *Guess:* a hit **blocks** the post with a message saying what to change, rather than holding it for review; each block is written to the audit log (rule, kind, first 200 characters). Word lists live in `apps/api/src/lib/textfilter.ts`. *Not covered:* caste slurs (many are also surnames, so they are left to reports), Indian languages in their own scripts, profile and job text, images.
- **R2 Duplicate diaries.** The same text (ignoring case and punctuation) as one of your own diaries from the last 7 days is blocked, deleted ones included.
- **R3 Copy-paste comments (MOD-04).** A comment of 25+ characters that you already left on the same post, or on 3 other posts in the last 24 hours, is blocked. Short ones like "Congratulations!" can repeat.
- **R4 Two diaries a day.** People can publish 2 diaries a day (India calendar day), down from 3. Deleted diaries still count; achievement posts (certifications, education) do not. The company limit (blogs and team photos) is also 2 a day since 17 Dec (A5).

## Industry-only posting topics (17 Dec 2026)

Ritwick: "Posting topics need to be related to industry only." Guesses are marked.

- **T1 Topic list.** Every topic now belongs to an industry. IT: Engineering, Product, Design, Data, Cloud and DevOps, Security, AI and machine learning, Testing and QA, Mobile development, IT services and support. Marketing: Digital marketing, Brand and content, Growth, SEO and search ads, Social media, Performance marketing, Marketing analytics, PR and communications, Email and CRM. *Guess:* the general career topics (Career growth, Interviews, Workplace, Learning, Leadership, Remote work, Freshers) are retired, not renamed. Migration `004_industry_topics.sql`; the database refuses an active topic with no industry, and admins must pick IT or Marketing when adding one.
- **T2 Old posts.** Posts already on a retired topic keep their label and stay in feeds and search, but the retired topics leave every topic picker and filter. Editing such a diary or blog asks for an industry topic.
- **T3 Any industry, chosen first.** Ritwick confirmed (17 Dec): people can post under any industry's topics, but must choose the industry first. The diary composer, diary editor and company blog editor show an Industry picker (empty for a new post) and then only that industry's topics.
- **T4 Topic only for members' posts (28 Dec, Ritwick: "In user updates can you only keep topic options instead of industry?"; replaces T3 there).** The diary composer and diary editor show one Topic list and no Industry picker. *Guess:* topics in the member's own industry come first under "Suggested for you", then the rest A to Z. Each topic still belongs to an industry behind the scenes, so Explore's industry filter keeps working. *Guess:* the company blog editor and the Explore filters keep the industry choice.
- **T5 Many more topics (28 Dec, Ritwick: "add as many topics as you can").** From 70 to 752, across the 12 industries (`apps/api/src/db/taxonomy.ts`). *Guess:* the list itself, and that general career topics stay out (T1). Because the list is long, topics are picked by typing part of the name, in the composer, the diary editor, Explore and post search. Settings shows only the topics you muted, with the same box to mute another. The live site picks the topics up on deploy.

## Regions, industries, own roles and company videos (17 Dec 2026)

Ritwick asked for more regions, more industries (HR and recruiting among them, where interviews can be discussed), a "my role is not mentioned" option with a text box, and YouTube links for companies but not for other users. Guesses are marked.

- **U1 Regions.** The location list grows from 27 to about 100 places: more Indian cities, plus the Gulf, South and Southeast Asia, East Asia, Australia and New Zealand, the UK and Europe, the US and Canada, Africa and Latin America, and regional remote options. Lists show the country ("Dubai, United Arab Emirates"), India first. Admins can add a location with its two-letter country code. *Not changed:* salary currency stays a free three-letter code (default INR) and "per day" limits still use India time.
- **U2 Industries.** Twelve industries: IT, Marketing, HR and recruiting, Finance and accounting, Sales and business development, Operations and supply chain, Consulting, Healthcare and life sciences, Education and training, Manufacturing and engineering, Media and creative, Legal and compliance. *Guess:* this list. Each has starter roles, skills and posting topics; some have certifications. HR and recruiting's topics include "Hiring and interviews". The list is fixed in code (`INDUSTRIES`); adding one needs a migration (005 widens the database checks).
- **U3 My role is not listed.** The last choice in the profile's role list opens a text box (2–80 characters). The typed role shows on the profile, in people search and suggestions, and counts as a role for applying. Choosing a listed role clears it. *Guess:* only for people's profiles; jobs still pick a role from the list.
- **U4 YouTube.** Companies can put YouTube links in blogs (an "Add video" box in the editor; the link plays inside the blog and the first video shows on the feed card), in team-photo captions, and in comments made as the company. People cannot: personal comments, achievement notes and diaries refuse YouTube links ("Only companies can share YouTube videos"). Videos play from youtube-nocookie.com.
- **U5 Every field of work (30 Dec, Ritwick: "make sure profile information is updated with all industries like music lawyers and education etc.").** From 12 to 27 industries. New: Music, arts and culture; Hospitality, travel and tourism; Retail and e-commerce; Construction, architecture and real estate; Agriculture and food; Energy, utilities and environment; Aviation, shipping and transport; Government, defence and public safety; Non-profit and social work; Science and research; Sports and fitness; Fashion and textiles; Beauty and wellness; Skilled trades and home services; Telecommunications. *Guess:* this list. Roles, skills and topics are each about 1,000 now, with deeper lists for law, education, media, healthcare, finance and manufacturing. "Finance and accounting" is now called "Finance, banking and insurance". Migration 030.
- **U6 Topics that moved.** *Guess:* 42 topics moved to the new industry they fit (Architecture to Construction, Solar energy to Energy, Theatre to Music and arts). They keep their ids, so old posts and muted topics are unchanged.
- **U7 Skills from any industry.** *Guess:* the profile's skill box now finds every skill, own industry first, because many fit several fields (an architect needs AutoCAD, listed under Manufacturing and engineering). Industry lists are shown A to Z.
- **U8 Job imports.** New role names that are also everyday title words (Architect, Writer, Founder) give way to the older matches, and new skills avoid everyday words, so imported jobs keep their roles and skills.

## BRD answers (17 Dec 2026)

Ritwick answered the open items A1-A9: A1, A2, A4 and A8 confirmed as built; A3, A5, A6 and A7 changed (see the table above); A9 still open.

- **V1 Tagging the client.** When an agency marks a job On behalf of a client, it can pick the client from companies on the platform (agencies are not offered). The job shows "On behalf of <client>" linked to the client's page, and the client's Admins and Owners get an in-app notification (`agency_job_tagged`) when the job is published, or when an open job is newly tagged. **Confirmed by Ritwick (17 Dec):** the client does not approve or remove the tag; it can report the job if the tag is wrong. A client not on the platform can still be named in free text. Switching the job to Direct clears the client.
- **Build guesses reviewed.** Ritwick confirmed D1, D2, D8, D9, D10, D13, P2, P3, P5, Q5, Q7, Q9, R1 (instant blocking, and caste slurs left to user reports) and R2 as built. Q4 changed: a post leaves its topic after 20 off-topic flags, not 3 (`LIMITS.offTopicFlagThreshold`).
- **V2 Agency review removed.** The admin console's Agency review tab and its endpoints are gone. Agencies are still labelled "Staffing agency" on their page and must label every job (COM-07).


## Tagging in your own posts, and Students (17 Dec 2026)

Ritwick: "users can tag their company and their verified colleagues and their followers" and "fresher cannot add experience and student cannot add experience in the profession". Guesses are marked.

- **W1 Who you can tag.** In a diary you can tag your company (one where your current job is **verified**), your verified colleagues (people with a verified current job at that company) and anyone who follows you. Not yourself, and nobody who blocked you or whom you blocked. *Guess:* up to 10 people and one company per diary; tags are chosen when posting (editing a diary does not change them); colleagues means **current** colleagues, not past ones; a pending job is not enough to tag the company (**confirmed by Ritwick, 17 Dec**). A "Tag" button in the composer opens the picker (`GET /me/taggable`).
- **W2 Consent.** Tagged people are notified ("post_tagged") and can remove their tag. The company's Owners and Admins are notified and can remove the company tag. The post shows "With … at …".
- **W3 Students.** Career stage now has three choices: Working professional, Fresher, Student (sign-up and profile). Students get a Student badge and, like Freshers, can apply for jobs without work experience.
- **W4 No experience for Freshers and Students.** They cannot add work experience entries, and cannot create a company profile (creating one adds your job there). **Confirmed by Ritwick (17 Dec):** switching to Fresher or Student is refused while you still have work experience entries; remove them first. Internships are not handled separately: a student who wants to list one stays a Working professional.

## Reshares (17 Dec 2026)

Ritwick: "Among the two posts you can post on a day you can also reshare others post to your profile and feed." This replaces the BRD's "no reposts". Guesses are marked.

- **X1 Daily limit.** A reshare is one of a person's 2 posts a day, shared with diaries ("1 of 2 posts left today"). A deleted reshare still counts, like a deleted diary. Achievement cards from the profile still do not count.
- **X2 What can be reshared.** Anyone with a verified email can reshare someone else's published diary, achievement, company blog or team photo, with an optional note (plain text, 500 characters, no links, same text filters as diaries; editable for 15 minutes). Not your own post, not a draft, and a post only once while that reshare is up. Resharing a reshare shares the original. Companies cannot reshare. **Confirmed by Ritwick (17 Dec).**
- **X3 Where it shows.** On the resharer's profile and in their followers' Following feed, as "Name reshared" with the note and the original inside. **Changed by Ritwick (17 Dec):** reshares also show in Explore and post search. In Explore's topic filter and in search, a reshare matches the original's topic, and search matches its note or the original's text. Blocks, mutes and removals of the original apply to the reshare too; when the original is deleted or removed, the reshare disappears from lists (confirmed).
- **X4 Counts and alerts.** Posts show a reshare count. The author of a personal post gets a "reshared your post" notification. Likes and comments on a reshare belong to the reshare.

## Courses tab (17 Dec 2026)

Spec: the "Courses tab requirements" doc (draft v0.1, answers from Ritwick on 17 Dec). Platform-owned courses: each chapter is one page written like a blog post, then a timed final exam. Guesses are marked.

- **C1 Authoring.** Platform Admins build courses in Admin > Courses: details, price (or Free), cover, suggested roles, chapters (Markdown with uploaded images and YouTube links, reorderable), and an exam question bank (2–6 options; more than one correct = "choose all that apply"; optionally linked to a chapter so failed learners are told what to review). Publishing needs at least one chapter, no empty chapters, and at least as many questions as each exam draws. *Guess:* Admins only (no separate Course Editor role yet); no versioning, so edits to a published course apply to everyone at once.
- **C2 Price (Q1).** Set by hand per course, 0 = free. **Payments are not built (Q2 deferred):** paid courses show a disabled Buy button ("Checkout is coming soon"); the API answers 402 `payments_not_ready`. An admin can give a person access from the Learners tab (for testing).
- **C3 Suggestions (COU-02).** Suggested for you = courses tagged with my primary role; if none, courses for my industry. Plus All courses (filters) and My learning.
- **C4 Access.** Chapter 1 is a free preview, even signed out. Chapters open in order; Next chapter marks one done. After the last chapter the exam opens for **3 months** (Ritwick) and the chapters stay open until then. Chapters must be finished within **3 months** of starting (Q14, Ritwick 21 Dec; was a 12-month guess). Enrolments still working through the chapters were moved from the old 12-month deadline to 3 months from when they started (migration 014). When the window closes, the content and exam close; a free course can be started again, a paid one must be bought again.
- **C5 Exam.** Questions drawn at random from the bank (default 20), options shuffled, timer (default 30 min) enforced on the server, never past the 3-month window; the page submits itself at zero. Answers arriving more than 60 seconds late are not counted, and an attempt left open past its timer counts as a failed attempt. Pass mark default 70%. Results show score and chapters to review, never the correct answers. Scores are never public.
- **C6 Attempts (Q5).** 3 included, 24 hours apart. Then a retake pack of 3 for 25% of the price (free for free courses; paid packs wait for checkout).
- **C7 Badge and certificate.** Passing issues a badge (score band: Pass, Merit 85%+, Distinction 95%+, *guess*), a downloadable PDF certificate and a public verification page `/certificates/<ID>`. The badge also appears in the profile's Certifications as "Verified course" (not self-declared, cannot be edited; it can be removed from the profile).
- **C8 Expiry (Q6) and renewal (Q13).** Every badge expires 2 years after it is earned. From 60 days before expiry the learner can renew: the exam reopens for 3 months with 3 attempts. Renewal costs 25% of the price (Ritwick 21 Dec; free for free courses; paid renewals wait for checkout).
- **C9 Share to feed (Q8).** After passing, "Post this achievement to my feed" is ticked by default; the learner can untick it before continuing. The post is an Achievement card marked "Verified course" and does not count toward the 2 posts a day.
- **C10 Must-have certifications (Q12).** A course can be linked to one entry of the certification list. Passing adds that certification (expiring with the badge), so jobs requiring it accept the learner. A job page that blocks someone for a missing certification links to the matching course.
- **C11 Who can take courses (Q7).** Any person with a verified email, freshers and students included. Companies cannot buy.
- **C12 Revocation.** Admins can revoke a badge with a reason (audit-logged). It leaves the profile, the certificate shows Revoked, and the person cannot re-enrol in that course.
- **Not built yet:** checkout and invoices, refunds, badge-expiry reminder emails, course versioning, question import from a spreadsheet, knowledge checks inside chapters.
- **Sample content.** `seed --demo` adds two sample courses (one free, linked to CKA; one paid at ₹999) when no courses exist. Retire or delete them once real courses are in.

## Admin console accounts (17 Dec, Ritwick's admin feedback)

Ritwick: admin should not post, should not see follow suggestions or applications, does not need its own profile; on login the console should show overall stats (users, posts, courses and so on), and every admin section should be reachable from it.

- **S1 Console-only accounts.** Admin accounts cannot post, comment, like, reshare, flag, report, follow, block, save jobs, apply, enrol in courses, create or join companies, or edit a profile. The API refuses these (403 `staff_account`, one check in `app.ts`); the screens hide the buttons. They can still sign in, change their password, read notifications, browse jobs, courses, posts and profiles (to moderate), and use the console.
- **S2 No profile.** An admin account has no public profile: `/users/:id` returns 404 for it, and it never appears in people search, follow suggestions or as a follow target. Signing in, `/`, `/me`, `/applications`, saved jobs and company pages send it to `/admin`. Its name still shows in the audit log.
- **S3 Moderators too (guess).** The same applies to Moderator accounts. Promoting a member to Moderator or Admin in the Users section turns that account console-only; demote them to give their profile back (nothing is deleted).
- **S4 Overview.** The console opens on Overview (`GET /admin/stats`): items needing attention (open reports with how many are over 48 hours, posts flagged off-topic, companies not yet verified), platform totals (members by stage, companies, posts by type, courses and enrolments, open jobs, applications, verified work history, comments/likes/follows) and new members and posts per day for 14 days (India days). Members exclude admin and moderator accounts. Tiles open the matching section; the open section is kept in the address (`/admin?tab=…`).

## Celebratory notifications (17 Dec, Ritwick: "course completion, certification and hired, job interview etc")

- **M1 Which events celebrate.** Passing a course exam, adding a certification, being shortlisted, being invited to interview, being hired, and a company verifying your role (the "etc", guess). Failing an exam, rejections and other status changes stay plain.
- **M2 What the person sees.** A highlighted amber card with an emoji label in Notifications, plus a one-time "Congratulations" pop-up with confetti the next time they open any page. Each pop-up shows once (Close or Take a look); reading the notification also stops it. Pop-ups only for celebrations from the last 30 days; oldest first if several are waiting. Reduced-motion users get no confetti.
- **M3 Only the person themselves (guess).** Followers are not told about hires or interviews, since a job change can be private. Certifications and course badges already reach followers through the feed post.
- **M4 Certification added** is a new notification type (in-app only by default; can be switched off in Settings).

## Direct messages (17 Dec, Ritwick: "add DM facility between users who follow each other")

This overrides the BRD's "no DMs" rule at Ritwick's request.

- **DM1 Who can message.** Two people can message each other only while both follow the other and neither has blocked the other. A Message button shows on their profile and in "New message" on the Messages page. People only; companies and admin/moderator accounts cannot message or be messaged. Sending needs a verified email.
- **DM2 After an unfollow (guess).** Earlier messages stay readable to both, but nobody can send new ones until they follow each other again.
- **DM3 After a block (guess).** The chat disappears for both people, history included (it comes back if they unblock and follow each other again).
- **DM4 Text only (guess).** Up to 2,000 characters, line breaks kept. No photos, files, voice or group chats. No editing or deleting a sent message.
- **DM5 Filters (guess).** The bad-language filter applies. Phone numbers, email addresses and links are allowed, because a chat is private. Up to 60 messages an hour per person, to slow spam.
- **DM6 Alerts (guess).** No notification or email per message. The top bar has a chat icon with the number of chats that have unread messages; an open chat checks for new messages every 5 seconds. No "seen" receipts.
- **DM7 Reporting (guess).** The person who received a message can report it (hover the message, then Report). Moderators see the reporter, sender and text in the reports queue and can remove the message; the sender is told. Moderators cannot read chats otherwise.
- **DM8 Sample chat.** `seed --demo` adds a short chat between Asha and Kabir (they follow each other) when no chats exist, so the live demo shows the feature.

## Recommendations between colleagues (17 Dec, Ritwick)

Ritwick: recommendations only between users who share work history; a user can ask colleagues from their work history or recommend them; the receiver chooses whether to highlight each one on their profile, at most 4; a recommendations count next to followers and following.

- **RC1 "Share work history" (guess).** Both people have a *verified* job at the same company and the dates overlap (a current job counts up to today). Pending or unverified jobs, and people who left before the other joined, do not count. Blocked people (either way) cannot exchange recommendations.
- **RC2 Shown without approval (guess).** A recommendation appears on the receiver's profile (in the Recommendations tab) as soon as it is written; the receiver can hide any of them, or highlight up to 4 at the top of the profile. Hidden ones are left out of the count.
- **RC3 One per pair.** One recommendation from A to B; the writer can edit or delete it at any time. It stays if either person later leaves the company.
- **RC4 Requests.** One open request per pair at a time, with an optional note. Writing the recommendation answers it. Declining is quiet (the asker sees "Declined" on their own page, not a notification).
- **RC5 What a recommendation holds.** Where you worked together, how you know the person (managed them, reported to them, same team, different team, worked on a project together) and 50 to 3000 characters of text. Bad-language and spam filters apply, as for comments.
- **RC6 Notifications.** "Asked you for a recommendation" and "wrote you a recommendation", in-app by default (email can be switched on in Settings). Not posted to the feed.
- **RC7 Where.** Profile: tabs "N followers · N following · N recommendations" that open the list; a Recommendations card with the highlighted ones; on a colleague's profile, "Recommend" and "Ask for a recommendation" buttons. Page `/recommendations`: Received (highlight/hide), Requests to me, Given (edit/delete), Ask a colleague.

## Find candidates and interview invitations (19 Dec, Ritwick)

Ritwick: company Recruiters, Admins and Owners can search people in a region who marked themselves Open to work, with filters for position, certification and experience level, and approach them with an "Invite for interview" button.

- **TS1 Who can search (confirmed by Ritwick, 21 Dec).** Owners, Admins and Recruiters of a *verified*, active company (content editors cannot). It uses the existing Open to work switch and the D10 privacy rule: people who currently work at any company the recruiter belongs to or works at never appear. People who blocked the recruiter or the company, and accounts that are suspended, deleted or staff, are left out.
- **TS2 Region.** A country is required (confirmed by Ritwick, 21 Dec); a city is optional. A person matches when the city or country is among their preferred Open to work locations *or* is where they live.
- **TS3 Position (guess).** Matches a person's preferred Open to work roles or their main role.
- **TS4 Certification.** Up to 2 from the certification list; the person must hold all of them, not expired (self-declared or from a course, the same rule as must-have certifications on jobs).
- **TS5 Experience levels (guess).** Student, Fresher, Entry (under 2 years), Mid (2 to 5), Senior (5 to 10), Lead (10+). Years are added up from the person's work history (pending and verified jobs, overlapping jobs counted once; rejected entries ignored). Cards also show "Verified jobs: X of Y" so recruiters can weigh it.
- **TS6 The invitation (contact sharing on accept confirmed by Ritwick, 21 Dec).** A note (20 to 1000 characters, bad-language filter applies), optionally tied to one of the company's open jobs. The person gets an in-app notification with the "Interview invitation!" celebration and an email. They answer on `/invites` (button on the Jobs page): **Accept** shares their email and phone with the company (shown on the company's Invitations tab) and notifies the recruiter; **No thanks** notifies the recruiter too. An accepted invitation does not create a job application; the person can still apply.
- **TS7 Limits (confirmed by Ritwick, 21 Dec).** One open invitation per company and person; 5 invitations per recruiter per India calendar day (Ritwick, 19 Dec; was 20); an invitation lapses after 14 days without an answer; after "No thanks" the same company can invite again after 30 days. A recruiter can withdraw an unanswered invitation (it disappears for the person).
- **TS8 Where.** Company management page: new tabs **Find candidates** and **Invitations** (all hiring roles). `seed --demo` turns on Open to work for Asha and Kabir and adds Arjun Nair (DevOps, 11 years, CKA) and Meera Iyer (marketing, Google Ads cert) once.

## Jobs listed by the platform ("Listed by Cohort") (20 Dec, Ritwick)

Ritwick: Platform Admins can list jobs that show "Listed by Connect", to bring people to the platform. Answers: people see the basics before signing up; once signed up they see everything and Apply links out to the employer's own site; the job names the real employer; an employer joining later does not take the job over (not now); only Platform Admins (not moderators) list jobs; salary and visa fields are optional; 60-day auto-close, must-have certifications and the 30-day expiry still apply; all jobs show on the Jobs page below the filters until someone searches, listed ones with a small tag.

- **LJ1 One platform company.** Listed jobs belong to one hidden company row (`companies.is_platform`, created on first use, named by `PLATFORM_NAME`, default "Connect"). It is verified, left out of company search, follow suggestions and the Overview company counts. Its page exists so the badge has somewhere to link. No member belongs to it; admins manage its jobs only from the console (Jobs tab, `/admin/platform-jobs`), and every change is in the audit log (`platform_job.*`).
- **LJ2 Employer by text (guess).** The employer is a free-text name and is not linked to a company page, even if that company is on the platform.
- **LJ3 What visitors see (guess).** Title, employer, location, work mode, type, experience, salary (if given), visa answers and the first 280 characters of the description, then "Sign up to apply". After sign-up or log-in they return to the job (`?next=`).
- **LJ4 Applying.** No on-platform application. Signed-in members get "Apply on <employer>'s site", which opens the link in a new tab and records the visit (`job_apply_clicks`). Must-have certifications hide the link and block the record, as for company jobs. The visit shows on the job ("You went to apply on …") and as "Went to apply" on Saved jobs for 30 days (the application expiry), then drops off.
- **LJ5 Pay optional.** Salary range and visa answers may be blank; a range must still have both ends and stay within 2× (A4). Blank shows "Salary not disclosed".
- **LJ6 Counts.** The console shows, per job, how many members went to apply (one per member) and how many saved it; the Overview's Open jobs tile adds "listed by us" and total "went to apply".
- **LJ7 Jobs page.** Before a search, the Jobs page lists every open job newest first (company and listed jobs together, listed ones tagged "★ Listed by Connect"). Searching still needs a location and a role. The API also accepts `listedBy=platform|companies` (not shown in the UI).
- **LJ8 No limit** on how many jobs admins list (guess).

## Invite a friend (21 Dec, Ritwick)

Ritwick asked for an invite-a-friend feature. The demo has no email sending, so members share a link themselves. Answers below are the recommended ones posted in the project thread; change any on request.

- **IF1 One personal link.** Each person member has one live link, `/signup?invite=<code>` (10 random URL-safe characters), made the first time they open `/invite`. It can be used any number of times (no cap, guess).
- **IF2 Sharing.** Copy button, plus WhatsApp, LinkedIn, X and Email (opens the member's own mail app) and the phone's share sheet where available. Connect never sends invite emails itself.
- **IF3 Who.** Person members only (professionals, freshers, students). Admin and moderator accounts get 403; companies have no account of their own.
- **IF4 When a friend joins.** The sign-up page shows "<name> invited you to Connect". On sign-up (email or Google), the new member follows the inviter automatically (one way), `users.invited_by` / `invite_code` are stored, and the inviter gets an `invite_joined` notification with the "A friend joined!" celebration, linking to the new member's profile to follow back. A dead or unknown code is ignored: the sign-up still works, uncredited. A signed-in member who opens a link goes to the home page.
- **IF5 New link.** "Make a new link" turns the old link off (`revoked_at`); people who already joined stay counted.
- **IF6 Rewards.** None for now. `/invite` lists "People who joined (N)" with Follow buttons; the admin Overview's Members tile adds "N joined from invites · N this week".
- **IF7 Where.** Page `/invite`; an "Invite a friend" card on the home sidebar under Courses for you. Migration 015_invite_friends.sql.

## 18 or over to apply for jobs (21 Dec, Ritwick)

Ritwick: "Make sign up age 16 but to apply for jobs you have to be 18."

- **AG1 Self-declared, once (guess).** No date of birth is collected (less personal data, same approach as the sign-up checkbox). The first time it matters, the person ticks "I confirm I am 18 or over"; it is stored as `users.adult_confirmed_at` plus a consent record of kind `age18`. API: `POST /me/confirm-age-18`; `/me` shows `account.adultConfirmed`. Blocked calls answer 403 with code `age_18_required`.
- **AG2 What needs it.** Applying to a company job, "Apply on the employer's site" for jobs listed by Connect, turning on Open to work, and accepting an interview invitation. Everything else (posting, following, courses, messages) stays open from 16.
- **AG3 Find candidates (guess).** Recruiters only see, and can only invite, people who confirmed 18 or over.
- **AG4 Existing accounts.** People who signed up before 17 Dec (when the sign-up checkbox said 18) count as confirmed (migration 016). The demo people (`seed --demo`) are marked as confirmed.
- **AG5 Sign-up.** The checkbox now reads "I am 16 or over (applying for jobs needs 18 or over)".
- **AG6 18+ only (Ritwick, 21 Dec: "Make it 18+ only").** Supersedes the 16+ sign-up in AG2 and AG5. The sign-up checkbox reads "I am 18 or over" (`confirmAge18`), sets `adult_confirmed_at` at sign-up and records an `age18` consent, so new members never see the separate tick. The one-time tick and its checks stay only for accounts that joined while sign-up was 16+.

## Name: Cohort (21 Dec, Ritwick)
- NM1. The platform is called **Cohort**; the domain is procohort.com (bought in Vercel, attached to the web project, www redirects to it). Every name shown to people changed: header, page title, footer, sign-up, invite texts, emails, "Listed by Cohort", course certificates (PDF heading and issuer "Cohort courses"), API docs title.
- NM2. Guess: internal names stay (`@connect/*` packages, database names, the `connect-api` Render service, demo login `admin@connect.local`). People never see them, and renaming the demo login would break the live demo database.
- NM3. Migration 017 renames the issuer on course certifications already issued and the platform company row.
- NM5. Logo: "Circle of people" (Ritwick, 21 Dec): a C made from a ring of dots, the leading dot amber (`components/Logo.tsx`). Browser tab icon `app/icon.svg` uses 7 bigger dots so it reads at 16px; `app/apple-icon.png` is the phone home-screen icon.
- NM6. Logged-out welcome page reworded as a professional network, not a job portal (Ritwick, 21 Dec): verified work history kept; sharing, learning and colleagues lead; jobs not pitched in the hero. Below it, "What makes Cohort different": 10 short points (verified history, colleague recommendations, recruiters find you, ad-free, 2 posts a day, on-topic posts, messages only between mutual followers, course badges, celebrate together (replaced "pay on every job" at Ritwick's ask), grow with colleagues); "no unanswered applications" is the third top card (Ritwick swapped it), never naming another platform.
- NM7. Welcome page, 23 Dec (Ritwick: update it once the five hiring features are ready): a section "Your network, when you want your next role" (`components/landing-hiring.tsx`) shows referrals, reply score, rejection reasons, skill fit and job alerts, each with a small made-up example. Guess: it sits below "What makes Cohort different", so the page still leads as a network (NM6). The third top card no longer promises that no application waits more than 30 days, because the live site does not run the timed task that closes them; it now says "See where you stand". The old promise can return once that task runs.
- NM4. Guess: emails come from `Cohort <no-reply@procohort.com>` once email sending is set up.

## Privacy policy (21 Dec, Ritwick)

- PV1. `/privacy` is a draft written for India's DPDP Act 2023 and DPDP Rules 2025, based on what the app actually stores. Not reviewed by a lawyer yet.
- PV2. Grievance Officer "Ritwick, Founder" (the job title is a guess) and contact thatritwick@gmail.com until an official address exists (Ritwick). Business legal name "Mediahoop", address "Siddh Amara, Bavdhan, Pune 411021" (Ritwick, 21 Dec); constants at the top of `app/privacy/page.tsx`.
- PV3. To match the policy, Download my data also includes sent messages, courses, exam attempts, badges and invite links; Delete my account also removes the messages you sent and turns off your invite link.

## More roles and skills (21 Dec, Ritwick)
Ritwick could not find Functional Project Manager, Technical Project Manager or Scrum Master under IT and asked to add those "and others wherever missed".
- RS1. Added about 200 roles (155 to 356) and 220 skills (191 to 415) across all 12 industries (`apps/api/src/db/taxonomy.ts`). IT now has Project, Technical Project, Functional Project and Program Managers, Scrum Master, Agile Coach, Product Owner, Delivery and Release Managers, architects, SAP/Salesforce/ServiceNow roles and more. New certifications: CAPM, PMI-ACP, PRINCE2, CSPO, PSPO I, SAFe Agilist, ITIL 4. The live site picks them up on deploy (seed adds missing names on every API start).
- RS2. Guess: a role name may appear in more than one industry when the job really exists there (Project Manager in IT, Operations and Core engineering; Program Manager in IT and Operations). Pickers that list every industry show "Project Manager (IT)" for those.
- RS3. Skill names are unique, so skills that several industries use (Project Management, Agile, Scrum, Jira, Excel, Stakeholder Management, Data Analysis, Power BI and similar, 24 in all) now have no industry and show for everyone. Migration 018 moved the ones that used to sit under one industry, keeping their ids, so profiles and jobs keep them.
- RS4. Guess: courses suggest by role, so the new roles have no course until an admin ticks them in the course editor.

## Terms of use (21 Dec, Ritwick: "Write terms of use in detail")

- TU1. `/terms` is a detailed draft under Mediahoop, Pune and Indian law (IT Act 2000, Intermediary Rules 2021, Consumer Protection Act 2019). Numbers (posts a day, invites, course attempts, badge expiry) come from `LIMITS` in packages/shared so the page stays in step with the app. Not reviewed by a lawyer yet.
- TU2. Guesses: course fees non-refundable after enrolment unless the law or the course page says otherwise, refund or swap if we withdraw a course; liability capped at the greater of 12 months' fees and ₹1,000; courts at Pune; grievances acknowledged in 24 hours and resolved within 15 days.

## Live site without sample data (21 Dec, Ritwick)
Ritwick: "Remove dummy course and users from live site."

- LV1. The live API start (`start:demo`, kept by name so Render needs no change) now runs `seed` without `--demo`: taxonomy lists only. Local development still uses `db:seed -- --demo`.
- LV2. What goes: the 7 demo logins (`admin@connect.local`, `owner@acme.test`, `recruiter@acme.test`, `asha@example.com`, `fresher@example.com`, `arjun@example.com`, `meera@example.com`) and everything they made (profiles, posts, comments, likes, follows, chats, recommendations, certifications), the companies Acme Software and Globex Marketing with their jobs, the 3 sample jobs "Listed by Cohort" (apply links on example.com), and the 2 "(sample)" courses. Real members' links to those (follows, likes, applications, saved jobs, notifications, a work entry at Acme) go too. Real accounts, their posts, the Cohort company, certification and taxonomy lists stay.
- LV3. It runs once, on the first API start after a real platform admin has set a password (any active admin whose email is not a demo login), so the site is never left without an admin. Until then the start log says "demo data not removed". Done is recorded as `demo-data-removed` in `schema_migrations` (`src/db/remove-demo.ts`).
- LV4. Anything real that a demo account created (a company, a listed job) is handed to that real admin instead of being deleted.
- LV5. Ritwick's admin console login is `thatritwick@gmail.com` (his choice, 21 Dec, knowing it becomes console-only. A misspelling, `thatriwick@gmail.com`, was briefly made admin; it is set back to a member account; set by `PLATFORM_ADMIN_EMAIL`, this is the default). The first try, `thatriwick+admin@gmail.com`, is deleted while it has no password (Resend had suppressed its email). The API creates it on start with no password and emails a link to set one (7 days; "Forgot password" sends a fresh one). An existing account with that email is made Platform Admin. Demo data is removed on the first API start after that password is set (Render's free API restarts whenever it wakes from sleep).

## Sign up with LinkedIn or a CV (21 Dec, Ritwick)
Ritwick: "Add a feature sign up with LinkedIn or sign up with CV. Fetch everything, and for work history mention not verified as those companies are not on our platform yet." Then: "For all users whose company is not on platform it should be marked as pending verification."

- CV1. LinkedIn's sign-in for outside apps (OpenID Connect) shares only name, email and profile photo. Work history, education and skills are only available to LinkedIn's approved partners, so "Continue with LinkedIn" creates the account and the person then uploads their LinkedIn profile PDF ("Save to PDF") or a CV to bring the rest over.
- CV2. "Continue with LinkedIn" appears on sign-up and log-in once `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` are set on the API (redirect URL `<WEB_ORIGIN>/api/auth/linkedin/callback`). A LinkedIn email that LinkedIn has verified signs in to an existing account with that email; a new member still picks Working professional / Fresher / Student, confirms 18+ and accepts the terms. Their LinkedIn photo becomes the profile picture. They have no password; Forgot password sets one.
- CV3. Guess: the CV file (PDF or Word .docx, up to 5 MB) is read in memory and never stored, in line with Ritwick dropping resume upload. Scanned image-only CVs cannot be read.
- CV4. Nothing goes on the profile until the person reviews it: headline, summary, city, phone, jobs, education, skills (only names from our skills list) and certifications, each with a tick box and editable fields.
- CV5. Work history at a company that is not on Cohort is shown everywhere as "Pending verification" (Ritwick). This applies to imported jobs and to jobs anyone adds by hand with "My company is not on Cohort yet". These jobs never time out.
- CV6. Once a company with the same name joins Cohort, the person sees "Send for approval" on that job; it then becomes a normal entry that the company approves (verified email needed, as for any entry).
- CV7. Guess: imported certifications are added without a feed post each (adding one by hand still posts it). A certification needs an issue date, so the review asks for one when the CV has none.
- CV8. Guess: Freshers and Students cannot import work history (17 Dec rule); education, skills and certifications still import.
- CV9. Guess: "Pending verification" jobs count toward the "Verified work history: X of Y" total and satisfy the "add at least one work experience entry" step for applying, but not toward experience years in Find candidates.
- CV10. Guess: reading is done by rules on our server, with no AI service, so no CV text leaves Cohort. An AI reader would be more accurate for unusual CV layouts and can be added later (it would need a new processor in the privacy policy).
- CV11. The privacy policy now mentions LinkedIn sign-in and that an uploaded CV is read and discarded.
## Real jobs from company career boards (21 Dec, Ritwick)
Ritwick asked for real jobs "from LinkedIn". LinkedIn's terms ban copying its listings and it offers no jobs feed, so it is not used. Offered: company career boards (free), Careerjet/Jooble feeds (free, apply via their site), Adzuna (paid licence). Ritwick chose company career boards.
- JI1. **Source.** Public job boards that hiring tools publish for each employer: Greenhouse, Lever, Ashby, SmartRecruiters. No keys, no cost. Each board is one row in `job_sources`; platform admins add, pause, update or remove boards in the console (Jobs tab, "Career boards"); actions are audited (`job_source.*`).
- JI2. **Starter list (guess).** 20 boards that had open India jobs on 21 Dec: Razorpay, Groww, InMobi, Druva, HackerRank, MongoDB, Okta, Databricks, Stripe, Rubrik, GitLab, Elastic, Twilio (Greenhouse); Paytm, Meesho, CRED, Mindtickle (Lever); Atlan (Ashby); Swiggy, Freshworks (SmartRecruiters). A test read found about 680 matching India jobs. TCS, Infosys and similar run their own career sites and cannot be read this way.
- JI3. **India only.** A job is imported only if one of its places is an Indian city on Cohort's list (common other spellings such as Bangalore, Gurgaon, Bombay are understood). A job in "India" with no known city, or a remote one, gets "Remote (India)". Places outside India on the same job are left off.
- JI4. **Role required.** The job's role is the longest Cohort role name found in its title, else a known other spelling (SDE → Software Engineer, KAM → Key Account Manager, ...). Jobs with no matching role are left out and counted as "left out" in the console. Imports cover all of Cohort's industries, not only IT and marketing.
- JI5. **Filled in by guess.** Experience comes from the description ("3-5 years", "5+ years"), else the title's seniority (Intern 0-1, Associate 0-2, Senior/Manager 4-8, Lead/Staff/Principal 7-12, Director/Head 10-20, otherwise 1-6). Skills are Cohort skill names found in the description (up to 12). Work mode and type come from the board when given, else on-site and full-time. Salary and visa stay blank (LJ5), so they show "Not disclosed"/"Not stated".
- JI6. **Kept in step.** Imported jobs go straight to open (no draft step), name the employer (LJ2), link to the job on the employer's board (LJ4) and are listed under the platform's admin account. While the employer still lists a job, its 60-day close date keeps moving forward.
- JI7. **Closing.** A job the employer takes down closes on the next read ("Taken down by employer" in the console) and reopens if it comes back. A job an admin closed or deleted by hand stays that way. A failed read changes no job and shows the error on the board's row. Removing a board closes its open jobs.
- JI8. **When.** Each active board is read once every 24 hours, by a timer inside the API (the free host runs no separate worker; `JOB_IMPORT=off` turns it off). The live API sleeps when idle, so the read happens the next time it is awake. "Update now" reads one board at once. At most 150 new jobs per board per read.
- JI9. **Not copied.** No other site's data is stored beyond what the employer's own public board publishes, and people always apply on the employer's site.

### 22 Dec change: Google and LinkedIn buttons only, no CV upload
Ritwick: "Remove cv and keep these two buttons [Sign up with LinkedIn, Sign up with Google]. So whoever has linkedin and google details can be fetched from there. Rest info remains same."

- SG1. The CV / LinkedIn PDF upload and its review page are removed (CV3, CV4, CV7, CV8, CV10 no longer apply). Sign-up and log-in show "Continue with Google" and "Continue with LinkedIn"; email and password sign-up stays.
- SG2. Google and LinkedIn share only name, email and profile photo with other sites, so that is what is filled in; the person adds jobs, education and skills on their profile as before. Both photos become the profile picture.
- SG3. Each button appears once its keys are set on the API (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`, `LINKEDIN_CLIENT_ID` + `LINKEDIN_CLIENT_SECRET`). Redirect URLs: `https://procohort.com/api/auth/google/callback` and `https://procohort.com/api/auth/linkedin/callback`.
- SG4. "Pending verification" for jobs at companies not on Cohort (CV5, CV6, CV9) is unchanged.

### 23 Dec change: reports are emailed for review
Ritwick: "send email to thatritwick@gmail.com for reported post and I can take a look on that id."

- RE1. Each new report is emailed to `REPORTS_EMAIL` (default thatritwick@gmail.com; empty turns it off) with who reported it, the reason, the text, and links to the item and the console. Removing or dismissing is still done in the console, so it is logged. Guess: this covers everything with a Report button (posts, comments, profiles, companies, jobs, messages), since they share one queue nobody else watches.
- RE2. Guess: only the first open report on an item sends an email. Repeat reports are listed in the console. After the first is resolved, a new report emails again.
- RE3. The text of a reported private message is not put in the email; it is shown only in the console.
- RE4. A post that enough readers flag as off-topic (Q4) also sends an email when it leaves its topic.

## Reply score for companies (23 Dec, Ritwick)
Ritwick approved "Reply score for companies": each company page shows how often and how fast it answers applicants. The rules below are guesses.

- RP1. **What it shows.** The share of applicants who got an answer and the typical (median) wait for it. It is on the company page, next to Apply on the company's jobs, and as a tag in the job list. Everyone sees it, signed in or not, and companies cannot hide it. The hiring team also sees the numbers behind it on the Manage page.
- RP2. **What an answer is.** The first time a recruiter shortlists, invites to interview, hires or rejects, or marks the position finalized (applicants are told). Opening an application ("Viewed") is not an answer, and neither is a job that closes by itself after 60 days, an application that expires after 30 days, or a deleted job.
- RP3. **What counts.** An application counts once it is answered, or once it has gone 14 days without an answer, or once it ended without one. A late answer still turns it into an answered one. Applications withdrawn before any answer are left out.
- RP4. Only applications sent in the last 6 months count, so a company can recover.
- RP5. No score until 5 applications count; until then the page says "Not enough applications yet".
- RP6. **Names.** "Replies quickly": 80% or more answered, typically within 7 days. "Usually replies": 50% or more. "Often doesn't reply": under 50%. The percentage is rounded down, so 100% means everyone.
- RP7. Jobs listed by Cohort and imported jobs have no score, because people apply on the employer's own site. An agency's score covers its own jobs, not its clients'.

## A reason with every rejection (23 Dec, Ritwick)
Ritwick approved "A reason with every rejection: recruiters pick one, such as 'needs more experience'. Where a skill is missing, Cohort suggests a matching course."

- RJ1. Rejecting an application, one at a time or several together, needs a reason. The API refuses a rejection without one. Rejecting several gives all of them the same reason.
- RJ2. Guess: eight fixed reasons: missing skills, needs more experience, overqualified, location or work permit, salary or notice period, not selected after interview, other applicants were a closer match, role filled or on hold. "Not selected after interview" is offered only for people at the Interview stage.
- RJ3. Guess: there is no free-text box, so nothing hurtful or legally risky can be sent. The recruiter sees the exact sentence the applicant will read before confirming.
- RJ4. "Missing skills" needs 1 to 5 skills, chosen from the skills on the job, so nobody is rejected for a skill the job never asked for. A job that lists no skills lets the recruiter pick from Cohort's whole list.
- RJ5. The applicant sees the reason in the notification and email, in My applications and on the job page. Only the applicant and the hiring company's recruiters can see it. It is in the applicant's data download, and the privacy policy mentions it.
- RJ6. Courses now have "Skills taught" in the course editor (`course_skills`). A missing skill suggests up to 2 published courses that teach it, leaving out ones already passed. With no matching course, only the skills show. Existing courses teach nothing until an admin ticks their skills.
- RJ7. Applications rejected before this change keep showing "Rejected" with no reason.
- RJ8. Applications that close because the job was finalized, removed or expired are not rejections and need no reason.

## How well do I fit? (23 Dec, Ritwick)
Ritwick approved "How well do I fit?" on each job, showing matched and missing skills.

- HF1. **What is compared.** The skills on the job with the skills on the member's profile, by exact name from Cohort's skill list. It shows a count ("4 of 9 skills match") and both lists, not a percentage or a verdict such as "poor fit". Guess: experience, location and pay are not part of it; must-have certifications keep their own box.
- HF2. **Where.** In full on the job page, and as a short label in the Jobs list and Saved jobs. A member with no skills yet gets one "Add your skills" link above the Jobs list instead of "0 of 9" on every job. Jobs that name no skills show nothing.
- HF3. **Private.** Guess: only the member sees it. Recruiters, company pages, visitors and admin accounts do not, and it never blocks applying.
- HF4. **Adding a skill.** Guess: a missing skill can be tapped to add it to the profile (self-declared, like every profile skill, up to the 30 limit). It works for skills of any industry, which the profile editor's list leaves out.
- HF5. The profile editor now also shows chosen skills from another industry, so they can be removed.
- HF6. **Imported jobs.** Their skills are read out of the ad (JI5), and the page says so. Lines an employer repeats in ads for many different roles ("About us", benefits) no longer count, nor does the employer's own name, and Excel, Spark, React, Workday and Blender must be capitalised ("you excel at" is not Excel). Skills are worked out again on each daily read, so jobs already imported are corrected too; a job an admin has edited keeps its skills.
- HF7. On 23 Dec, 655 of the 669 open jobs read from the starter boards had at least one skill after this clean-up.

## Job alerts by email (23 Dec, Ritwick)
Ritwick: "Job alerts on email", from the idea "an email when a new job matches their role and city".

- JA1. **What matches.** The role and city on the member's profile, plus their Open to work roles and cities while that is on. A role name used in several industries matches in all of them. Guess: remote jobs in the member's country (such as "Remote (India)") and "Remote (Worldwide)" jobs count as their city. Both company jobs and jobs listed by Cohort are included.
- JA2. **Left out.** Jobs the member applied for (or opened on the employer's site), and jobs of companies they blocked.
- JA3. **Who.** Guess: on by default for every active member with a verified email who confirmed 18 or over. Members with no listed role or no city get nothing until they add them. Admins and moderators never get them.
- JA4. **When.** Guess: one email a day at most, and none when nothing new matched. It lists up to 10 jobs, newest first, and counts the rest. A first alert looks back 7 days. Sent from inside the API (`lib/job-alerts.ts`; `JOB_ALERTS=off` turns it off) the first time it is awake after 8 AM India time, and never after 9 PM.
- JA5. **Daily total.** At most 50 alert emails a day for the whole site (`JOB_ALERTS_DAILY_MAX`), so alerts cannot use up the mail plan's daily limit that sign-up links and password resets need. Members left out come first the next day. Raise it with a paid mail plan. After 3 failed sends in a row the run stops, and jobs that failed to send are in the next day's alert.
- JA6. **Turning it off.** A link in every email (no sign-in; one click on the page, since mail scanners open links), the mail app's own Unsubscribe button, the Jobs page, and Settings > Notifications ("Job alerts").
- JA7. A matching entry also appears under the bell; it can be turned off separately in Settings. The privacy policy names job alerts as a use of the profile's role and city.

### 23 Dec: referrals from verified colleagues
Ritwick approved the flow described in the project chat ("Referrals from verified colleagues"). RF3-RF5 and RF7-RF10 fill gaps in it and are guesses.

- RF1. On an open job, a member can ask someone they follow whose **current job at that company is verified by the company** to refer them. Blocks, suspended accounts and people already at the company are left out.
- RF2. The referrer agrees (with an optional note) or declines. The member always applies themselves; nothing reaches the company before that. Recruiters then see "Referred by ...", the referrer's title and the note, in the new-application notification, the applicant list and the application. If the member had already applied, the referral is added to that application and the recruiters are told.
- RF3. Guess: one request or referral at a time per job, up to 5 requests a day, and nobody is asked twice about the same job after declining or not replying.
- RF4. Guess: a member can ask only for a job they could apply to (18+, verified email, profile ready, must-have certifications).
- RF5. Guess: the referral counts only while the referrer still works there. If they have left before the member applies, it is not attached.
- RF6. After a decline, or 7 days without a reply, the member gets the same "isn't available" message, so nobody has to explain. The expiry runs inside the API because the live host has no separate worker (now with the other timed tasks, TT1).
- RF7. Privacy: the referrer hears only if the person is hired through Cohort. They are not told whether the person applied or was rejected. Guess: the member sees the referrer's note as well as the recruiters.
- RF8. Listed and imported jobs: employees are found when a verified company on Cohort has the **same name** as the employer (capitals ignored). The referrer uses their company's own process, and the member can press "Mark as referred" for their own record. Cohort does not notify that employer.
- RF9. Guess: chats need both people to follow each other (DM1), so agreeing to refer someone for a listed job also follows them back. The page says so before they agree.
- RF10. Guess: for an agency job on behalf of a client, the tagged client's employees can refer; with no tagged client there are no referrals. Deleting an account deletes its referrals.

### 23 Dec change: timed tasks run on the live site
The live site had no worker, so applications did not expire, company jobs did not close and reminders were not sent. Ritwick asked for this to be fixed.

- TT1. The API runs the timed tasks itself, 90 seconds after it starts and then hourly while awake. It is woken hourly from 7 AM to 12 AM India time, so a task can run up to about 7 hours late overnight. No paid service is needed.
- TT2. Each change re-checks that the item is still due, so a company's answer given at the same moment wins, and nobody is notified twice.
- TT3. Guess: emails from timed tasks are limited to 25 in any 24 hours (`TIMED_EMAILS_DAILY_MAX`), because the mail plan allows 100 a day in all. The status change and the in-app notification are immediate; only the email waits. An email that could not go out within 7 days is dropped.

## Search suggestions and hidden admins (26 Dec, Ritwick)
Ritwick: "Platform Admin should not be shown in users" and "Search tab should not show all users by default. Instead show only suggestions from the same organisation or people users follow."

- SS1. With nothing typed and no role or skill picked, People search shows only current colleagues and people the member follows (colleagues first, each with the reason). The API enforces it, so the full member list cannot be read that way. Typing, or picking a role or skill, still finds every member. Reading chosen: "people users follow" = people this member follows, not their followers.
- SS2. Guess: "same organisation" = both list the same company as a **current** job. Entries still waiting for approval count, as they do on profiles; rejected ones and past jobs do not. Employers not on Cohort match by name (capitals ignored). Members with neither, and visitors who are not signed in, see a hint to type a search. Companies and Posts tabs are unchanged.
- SS3. S2 already kept admins and moderators out of search and suggestions. A member who later became staff was still visible through what they did before: they are now also left out of follower and following lists and counts, feeds, posts, comments, tags, tag pickers, recommendations and the invite list. Nothing is deleted; it returns if they are demoted. An old direct chat stays readable for the other person, and a company's own Members page still lists everyone with access.
- SS4 (27 Dec, Ritwick: "I don't want you to suspend cohort admin. Logged in users should not be able to search cohort admin that's all."). The member account named "Cohort Admin" stays active, and People search leaves it out, typed or suggested, signed in or not. The rule goes by the exact name, so a member who takes that name is not found either. Its profile link and everything else are unchanged.

## Who viewed your profile (26 Dec, Ritwick)
Ritwick asked for "Who viewed your profile for users". Later the same day: "No need to ask user. Update privacy policy accordingly. dont give option to keep private." PV1 and PV4-PV8 are guesses.

- PV1. **What is shown.** Name, photo, headline and the date of the latest visit. Each visitor appears once, newest first, up to 100. It is on its own page (`/me/viewers`), linked from the member's profile and a card on Home.
- PV2. **Told, not asked.** The privacy policy promises to tell members before a change in how their data is used, so members who joined earlier see a one-time notice at the top of the site. Their visits are recorded from after it appears. People who join from now on accept the policy that says so. The notice is a guess; Ritwick ruled out a question, not a notice.
- PV3. **No private option** (Ritwick). Every member's visits show. The first version, live for a short time on 26 Dec, asked members to choose; those choices were dropped.
- PV4. Everyone sees the names of the people who viewed their profile.
- PV5. Visits are shown for 90 days, then deleted.
- PV6. Not recorded: people who are not signed in, admin and moderator accounts, a member's own visits, and visits between people who blocked each other. A recruiter opening an application or a Find candidates result is recorded only if they open the full profile page.
- PV7. No notification or email for each visit.
- PV8. It is free for everyone. The privacy policy describes it, and visits are in the data download and removed with the account.

## Sign-up security fixes (29 Dec, Ritwick)
Ritwick: "Someone who signed up with another person's email can still get in after the real owner uses Google or LinkedIn" and "Anyone can register a well-known company with a Gmail address and be marked verified. This has to be a company domain name for email id, can't be just any mail id."

- SF1. When Google or LinkedIn confirms an email whose Cohort account never confirmed it, the old password, sessions, unused links and any other linked sign-in are removed before the person is let in. They get an email saying so and asking them to check the profile. Resetting the password on such an account also removes a linked Google or LinkedIn sign-in. Profile details typed earlier are kept, because it is often the same person.
- SF2. Accounts already linked this way are cleaned up once (migration 028): the old password and all sessions are removed. The owner signs in again with Google or LinkedIn, or uses "Forgot password".
- SF3. A company needs its own email domain. Free and throwaway mail providers (about 35,000, from the `free-email-domains` package, pinned) are refused when a page is created and when a work email is confirmed.
- SF4. Guess: the company website must be on the same domain as the email, so an unrelated domain cannot sit beside a well-known company's website. A company whose email and website use different domains has to enter the website on its email domain.
- SF5. Guess: companies already verified with a free email address lose verification when the API starts. Employment verified there becomes "Not verified by company", their jobs leave search and take no new applications, and Owners and Admins are told.
- SF6. Not covered: a person can still give a page any name if they own some domain (nobody reviews names, A3). The domain is shown on the company page.

## Getting found on Google (29 Dec, Ritwick)
Ritwick asked to build everything on the "Getting Cohort found on Google" list that needs no help from them, and chose "Yes, with an off switch" for member profiles on Google. The rest are guesses.

- GS1. **Readable pages.** Welcome page, jobs, companies, courses, people, posts and certificates are sent with their text, title, description and share card already filled in for visitors. The data is kept for up to 5 minutes. If the API is asleep, a search engine gets an error rather than an empty page, so it tries again later; people get the page as before.
- GS2. **One address.** `https://procohort.com` is the main address; the old vercel.app address forwards to it (except `/api`). `/sitemap.xml` and `/robots.txt` exist, missing pages answer "not found", and private pages (messages, settings, admin and so on) are marked noindex. Titles say "Cohort (ProCohort)" on the welcome page because "Cohort" alone is a common word.
- GS3. **Role and city pages** (`/jobs/roles/…`, `/jobs/cities/…`) are listed only from 5 open jobs, with facts counted from the jobs. Google's job label goes only on jobs a company posted on Cohort. Imported jobs and jobs listed by the platform do not carry it, because Google wants the employer's permission and the full text.
- GS4. **Readable links**, such as `/jobs/software-engineer-acme-<id>`. The id at the end is what counts, so old links still work.
- GS5. **Profile switch** (Ritwick): "Show my profile on Google" in Settings, on by default. Profiles with nothing filled in, unconfirmed emails, staff and "Cohort Admin" (SS4) are never listed.
- GS6. The privacy policy promises to tell members before a change in how their data is used. So members who joined earlier are listed only after they have seen a one-time notice.
- GS7. A person's diaries and achievements follow the switch of the author and of everyone tagged. Reshares and team photos are not listed. Comments and recommendations are left out of what search engines get.
- GS8. Only verified companies are listed.
- GS9. The blog (`/blog`) stays hidden until the first article has a publish date in `apps/web/src/content/articles.ts`. Articles need real experience added and Ritwick's OK. No bulk writing.
- GS10. Members can copy a link or website code for their profile, and a link for a certificate. Certificate pages stay off Google.
- Dates on the site are shown in India time for everyone, so the server and the browser print the same date.

## Android app (29 Dec, Ritwick)
Ritwick: "Lets work on android mobile app. Create one." The rest are guesses.

- AP1. **The website as an app.** `apps/android` opens procohort.com full screen through the phone's Chrome (a Trusted Web Activity). It is not a separate native app, so it has every feature of the site and updates with it. This replaces the Expo plan in the stack table. An embedded web page (WebView) was not used because Google blocks its sign-in there.
- AP2. App id `com.procohort.app`, name "Cohort", Android 7 and newer, built for Android 16 (Google Play's rule for new apps since 31 August 2026).
- AP3. The repository is public, so the signing key is kept in the project's private files and GitHub builds unsigned files only.
- AP4. Links to procohort.com, such as those in emails, open in the app when it is installed.
- AP5. Phones get a tab bar at the bottom (Feed, Jobs, Courses, Search, Profile) for signed-in members, in the app and in mobile browsers. It is hidden during a course exam and while typing.
- AP6. Without a connection the site shows a short "You are offline" page. Nothing else is stored on the phone.
- AP7. `/delete-account` explains how to delete an account without signing in, because Google Play requires such a page.
- AP8. Not built yet: push notifications. If paid courses are sold inside the app, Google Play's payment rules must be checked first.
