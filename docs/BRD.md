# Business Requirements Document: Professional Network and Hiring Platform

Working title: to be decided | Version: 0.1 draft | Date: 16 December 2026 | Prepared for: Ritwick (product owner) and Claude Code


## 1. Purpose and vision

A social and hiring platform for professionals where work history is verified by the companies themselves, pay and visa terms are stated up front, and job seekers can always see where their application stands. Launch industries are IT and Marketing, with a design that extends to all industries later.

Problems addressed

- Existing networks are cluttered with unrelated and low-value posts.

- Work history is self-claimed and cannot be trusted.

- Job posts hide salary and visa terms.

- Applicants rarely hear back and cannot see their status.

Proposed success measures (first six months, to be calibrated)

- At least 60% of employment entries verified or answered by the company.

- 100% of published jobs carry a salary range and visa fields.

- At least 80% of applications reach a final status (not Expired).


## 2. Product principles

- Verified over claimed. Employment is confirmed by the company, on entry and on exit.

- Transparent by default. Salary, visa terms, company policies, and application status are visible.

- Calm feed. Text-first posts for employees, posting limits (reshares count toward them), no ads, no unrelated content.

- Privacy for job seekers. Open-to-work and applications are never exposed to the current employer.

- Simple graph. Anyone can follow anyone. There are no connection requests.


## 3. Scope

In scope (MVP to Phase 3): accounts, employee and company profiles, company verification, employment approval workflow, follow, posts (diaries, achievements, team photos, blogs), comments and likes, jobs, applications with status tracking, search, notifications, moderation, admin console. Delivered on web, iOS, and Android.

Out of scope for now: direct messaging, payments and ads, video and live events, resume file upload or parsing, AI matching, company reviews, referrals, assessments, industries other than IT and Marketing, freelancer and individual-recruiter accounts.


## 4. Confirmed decisions and assumptions

Confirmed by the product owner

- Launch region is India, UI in English. Currency and visa fields support global values.

- Platforms: web, iOS, and Android on one shared backend.

- Free for MVP. No payment features.

- Fixed lists of roles and skills for IT and Marketing, extendable by admins.

- Login by email and password or Google, with email verification.

- Freelancers and individual recruiters cannot join. Freshers and staffing agencies can.

- Company profiles are created by a verified user, then verified by email domain.

- Threaded comments with edit and delete, a single Like reaction, reshares (17 Dec), no direct messages.

- Education and certifications are self-declared with an optional credential link.

- Company policy fields: notice period and buyout policy, work mode, probation period, relocation support.

- Applications use the profile as the resume plus an optional short note.

- Safeguards proposed in the risk review are adopted (company verification, unverified-state fallback, multi-admin companies, privacy of open-to-work, posting rules, moderation, tag consent, data protection).

- Technology: Claude Code recommends the stack (see section 10).

Assumptions made by the BA are listed in section 13 for confirmation.


## 5. Users and roles

Account types

- Employee: any individual professional, either a Working professional or a Fresher.

- Company: a company or staffing-agency profile. It has no login of its own and is operated by employee accounts holding a company role.

Company roles

- Owner: everything, including transferring or deleting the company.

- Admin: members, employment approvals, company policies, profile.

- Recruiter: jobs and applications.

- Content Editor: posts, blogs, team photos, comments as the company.

A person can hold a company role only if they have a verified employment entry at that company, confirmed with a work email on the company domain. This is how recruiters participate: only as members of a verified company or agency, never as independent accounts.

Platform roles (internal): Platform Admin and Moderator.


## 6. Functional requirements

Priority: M = must have, S = should have, C = could have. Phase is shown in section 11.


### 6.1 Accounts and onboarding

- ACC-01 (M) Sign up with email and password or Google. Email verification is required before posting, following, or applying. User confirms age 16 or over and accepts terms and privacy policy.

- ACC-02 (M) At sign-up the user is an Employee and chooses Working professional or Fresher. There is no freelancer or self-employed option. Company profiles are created later from a verified account (COM-01).

- ACC-03 (M) Login, logout, password reset, and session management on web and mobile, with rate limiting and lockout.

- ACC-04 (M) Account deletion and personal data export, in line with India’s DPDP Act and GDPR.

- ACC-05 (S) Optional two-factor authentication.


### 6.2 Company profiles and verification

- COM-01 (M) A verified user can create a company profile: name, type (Company or Staffing Agency), industry, size band, website, email domain, headquarters, about, logo. The creator becomes Owner.

- COM-02 (M) Verification: the Owner proves control of the company domain by a one-time code sent to a work email on that domain. A Verified badge is shown. Agencies are verified the same way, with no manual review (A3).

- COM-03 (M) An unverified company can edit its profile and be viewed, but cannot approve employment, publish jobs, or post.

- COM-04 (M) One profile per domain. If a profile already exists, the user requests to join as a member instead of creating a duplicate.

- COM-05 (M) Member management with the four roles in section 5. At least one Owner at all times. Ownership can be transferred.

- COM-06 (M) Company policies set at company level: notice period (days), notice buyout allowed (yes or no), default work mode, probation period (months), relocation support (yes or no), default visa sponsorship, default hiring of foreigners. Jobs can override work mode, visa, and foreigner fields.

- COM-07 (M) Staffing agencies must mark every job as Direct or On behalf of a client. The label is shown to applicants. The client name is optional.

- COM-08 (S) Companies not yet on the platform can be invited by an employee whose entry is waiting for them (see VER-01).


### 6.3 Employee profile and resume

- EMP-01 (M) Profile fields: name, optional avatar, headline, location, industry (IT or Marketing), primary role (from the role list), skills (from the skill list, up to 30), summary (up to 1,000 characters).

- EMP-02 (M) Work experience entries are linked to company profiles through the verification workflow in 6.4.

- EMP-03 (M) Education entries: institution, degree, field, years. Certification entries: name, issuer, issue date, optional expiry, optional credential ID or link. Both are labelled Self-declared.

- EMP-04 (M) When adding an education or certification entry, the user can choose Share to feed. This creates an Achievement post (POST-02).

- EMP-05 (M) The top of the profile shows the current job first, with company, role, tenure, and verification state. Sub-details show the company’s notice period and buyout policy, work mode, and the person’s Open to work status.

- EMP-06 (M) Open to work is a toggle with preferred roles and locations. It is visible only to logged-in Recruiters of companies other than the person’s current employer. It is never visible to any member of the current employer and is not shown to the general public.

- EMP-07 (M) Fresher profiles show a Fresher label and omit the current-job block.

- EMP-08 (M) Contact details (email, phone) are private by default.


### 6.4 Employment verification workflow

- VER-01 (M) The employee adds an entry: company, title, employment type (full-time, contract, intern), location, start date, and end date or Current. The entry is created as Pending join approval and a request goes to company Admins.

- VER-02 (M) The company approves, rejects with a reason, or proposes a correction to the title or start date. The employee accepts or declines a correction.

- VER-03 (M) Exit: the employee requests an exit with an end date. The company approves, rejects, or proposes a different date. A company Admin can also record an exit, and the employee can dispute it within 14 days.

- VER-04 (M) If the company does not respond in 14 days (reminders on day 7 and day 14), the entry or the exit shows publicly as Not verified by company. It stays visible, and the company can still approve later.

- VER-05 (M) Rejected entries are hidden from the public profile. The employee is told why and can edit and resubmit up to three times.

- VER-06 (M) Only verified entries count toward the Verified work history indicator and toward company-member eligibility.

- VER-07 (M) Every change to an entry is stored in an audit trail.


### 6.5 Follow

- FOL-01 (M) Any user can follow any employee or company with no approval step, and can unfollow. Follower and following counts and lists are shown.

- FOL-02 (M) Block and mute users or companies.

- FOL-03 (S) Follow suggestions based on role, industry, and shared companies.


### 6.6 Posts, comments, and feed

- POST-01 (M) Experience diary (employees): plain text only, up to 500 characters, one required topic from a fixed list. No images, no links, no video. Limit of 3 per day.

- POST-02 (M) Achievement (employees): a structured card for an education or certification entry with an optional note of up to 500 characters.

- POST-03 (M) Team photo (companies): 1 to 10 photos (JPG, PNG, or WebP, up to 10 MB each), caption up to 500 characters, tag up to 20 people. Tagged people must be verified current employees of that company. Each tagged person is notified and can remove their tag. EXIF data is stripped and images pass automated moderation.

- POST-04 (M) Company blog: long-form rich text with headings, lists, links, and inline images, up to 50,000 characters, a cover image, and a topic. Draft and publish states.

- POST-05 (M) Companies are limited to 3 feed posts per day. Job postings do not count and appear once in followers’ feeds as a job card.

- POST-06 (M) Authors can edit a post for 15 minutes with an Edited marker. Authors can delete at any time.

- CMT-01 (M) Any employee or company (acting through a member with the right role) can comment on posts and blogs. Up to 1,000 characters, two levels of threading.

- CMT-02 (M) Comment authors can edit for 15 minutes and delete their own comments. Post authors can remove comments on their posts. All comments can be reported.

- REA-01 (M) One Like reaction on posts and comments, with a count.

- FEED-01 (M) Home has two tabs. Following is chronological, from accounts the user follows. Explore is the latest posts, filterable by industry and topic. There are no ads and no injected unrelated content. Reshares (17 Dec) appear in Following, not in Explore.

- FEED-02 (S) Users can mute topics.


### 6.7 Jobs

- JOB-01 (M) Recruiters and above can create a job: title, role, description, location(s), work mode (onsite, hybrid, remote), employment type, experience range, skills, number of openings, salary range, visa sponsorship (yes or no), hiring foreigners (yes or no), relocation support (yes or no), and, for agencies, the hiring type.

- JOB-02 (M) Salary is mandatory. Minimum and maximum, currency (default INR), and pay period (default per year) are all required. Minimum must not exceed maximum, and maximum must not exceed 2 times the minimum (configurable). A job cannot be published without these and the visa fields.

- JOB-03 (M) Job statuses: Draft, Open, Finalized, Deleted. Only Open jobs appear in search.

- JOB-04 (M) Finalized: the recruiter marks the position finalized, optionally with the number hired. The job disappears from search immediately. The job page stays reachable by link and from applicants’ history, with a Position finalized banner. Active applicants are notified.

- JOB-05 (M) Delete: the job is soft-deleted, removed from search, and applicants are notified. Their application record shows Job removed.

- JOB-06 (M) An Open job can be edited. Changes to salary or visa fields are logged and shown as Updated on a date.

- JOB-07 (M) The job detail page shows the company (with Verified badge), the company policies (COM-06), salary, visa and foreigner terms, posted date, and the Apply button.

- JOB-08 (S) Show transparency counters: total applications and how many have been reviewed.

- JOB-09 (S) Open jobs auto-close 60 days after publishing unless renewed (see assumption A1).


### 6.8 Applications

- APP-01 (M) Employees apply from the job detail page. They need a verified email and a minimum profile (headline, role, and either one experience entry or the Fresher label). A snapshot of the profile is attached at the time of applying.

- APP-02 (M) An optional note of up to 500 characters. One application per job per person. The applicant can withdraw.

- APP-03 (M) 30-day expiry: every application expires 30 days after submission if it has not reached a final status. Expired applications leave the recruiter’s active list and the applicant is notified on day 23 and on expiry. Moving an application to Shortlisted or Interview restarts the 30-day timer (assumption A2). The person can reapply while the job is Open.

- APP-04 (M) Application statuses: Applied, Viewed, Shortlisted, Interview, Hired, Rejected, Withdrawn, Expired, Position finalized. Each change is timestamped.

- APP-05 (M) Applicants see their own status timeline on the job detail page and in a My Applications list. They never see other applicants.

- APP-06 (M) Recruiters see an applicant list with filters, can change status, and can bulk reject. Opening an applicant profile sets the status to Viewed.

- APP-07 (M) A new application creates a notification for the company (Recruiters and above), with an email digest option.

- APP-08 (M) Applications are visible only to Recruiter-and-above members of the hiring company. They are never visible to the applicant’s current employer.


### 6.9 Search

- SRCH-01 (M) Job listing page with required filters Location and Role. Optional filters: work mode, employment type, experience, minimum salary, visa sponsorship, hiring foreigners, posted date, company. Sort by newest or salary.

- SRCH-02 (M) Only Open jobs are returned. Results are paginated.

- SRCH-03 (M) Search for people and companies by name, role, skills, and company.

- SRCH-04 (S) Search within posts and blogs by keyword and topic.

- SRCH-05 (C) Saved jobs.


### 6.10 Notifications

- NOT-01 (M) Channels: in-app, mobile push, and email, with per-event preferences.

- NOT-02 (M) Events: new follower; comment or like on my post; tagged in a photo; employment approval requested, approved, rejected, or corrected; exit requested; application received; application status changed; application expiring or expired; job finalized or deleted; company role granted; company verified; moderation outcomes.


### 6.11 Moderation and safety

- MOD-01 (M) Report any post, comment, profile, company, or job with a reason. Moderators work a queue, with a target of acting within 48 hours.

- MOD-02 (M) Community guidelines and terms covering harassment, defamation, discrimination, and spam. Automated text filters and image moderation on uploads.

- MOD-03 (M) Impersonation reports for people and companies, with a suspension path.

- MOD-04 (M) Rate limits on posting, commenting, following, and applying. Basic spam and bot detection.


### 6.12 Admin console

- ADM-01 (M) Review queues for agency verification, reports, and impersonation claims.

- ADM-02 (M) Manage the role, skill, topic, and location lists.

- ADM-03 (M) Suspend or restore users and companies, with an audit log of all admin actions.

- ADM-04 (S) Basic metrics dashboard.


## 7. Status models

Employment entry: Draft → Pending join approval → Verified current (or Not verified by company after 14 days, or Rejected). Then Exit requested → Verified ended (or Ended, not verified by company after 14 days).

Job: Draft → Open → Finalized. Open or Finalized → Deleted (soft). Optional Open → Auto-closed.

Application: Applied → Viewed → Shortlisted → Interview → Hired. Any active status can end as Rejected, Withdrawn (by the applicant), Expired (30 days), or Position finalized (job closed).

Company: Unverified → Verified (agencies pass through Under review).


## 8. Data model (entities and key fields)

- User: id, email, auth provider, status, role (user, moderator, admin), email_verified_at, terms_accepted_at.

- EmployeeProfile: user_id, name, avatar, headline, location, industry, primary_role_id, summary, career_stage (working or fresher), open_to_work, open_to_work_prefs.

- Company: id, name, type (company or agency), industry, size_band, domain, website, hq_location, about, logo, verification_status.

- CompanyMember: company_id, user_id, role (owner, admin, recruiter, content_editor), added_by.

- CompanyPolicy: company_id, notice_period_days, buyout_allowed, work_mode, probation_months, relocation_support, default_visa_sponsorship, default_hiring_foreigners.

- EmploymentEntry: id, user_id, company_id, title, employment_type, location, start_date, end_date, is_current, status, requested_at, decided_at, decided_by, rejection_reason, exit_status, exit_requested_at.

- Education: id, user_id, institution, degree, field, start_year, end_year.

- Certification: id, user_id, name, issuer, issued_on, expires_on, credential_ref.

- Post: id, type (diary, achievement, team_photo, blog), author_user_id, author_company_id, body, topic_id, status, edited_at, created_at.

- PostMedia: id, post_id, url, width, height, sort_order.

- PostTag: post_id, tagged_user_id, status (active, removed).

- Comment: id, post_id, parent_id, author_user_id, as_company_id, body, edited_at.

- Reaction: target_type, target_id, user_id.

- Follow: follower_user_id, target_type (user or company), target_id.

- Block: blocker_user_id, blocked_type, blocked_id.

- Job: id, company_id, created_by, title, role_id, description, work_mode, employment_type, exp_min, exp_max, openings, salary_min, salary_max, currency, pay_period, visa_sponsorship, hiring_foreigners, relocation_support, hiring_type, client_name, status, published_at, finalized_at, hired_count.

- JobLocation: job_id, city, country.

- Application: id, job_id, user_id, note, profile_snapshot, status, submitted_at, expires_at, updated_at.

- ApplicationStatusHistory: application_id, status, changed_by, changed_at.

- Notification: id, user_id, type, payload, read_at, created_at.

- Report: id, reporter_id, target_type, target_id, reason, status, resolved_by.

- Taxonomy: Role, Skill, Topic, Location (with industry tags).

- AuditLog: actor_id, action, target, before, after, at.


## 9. Non-functional requirements

- Security: follow OWASP ASVS basics; hashed passwords; HTTPS only; role-based access checks on every endpoint; upload scanning; secrets kept out of the code.

- Privacy and compliance: consent records; data export and deletion; privacy policy and terms; store data in an India region; retention rules for deleted accounts.

- Performance: typical API responses under 500 ms at the 95th percentile; job search results under 1 second; feeds paginated.

- Scale target for MVP: 10,000 users and 1,000 companies, with a path to 10 times that.

- Availability: 99.5% uptime target, daily backups, tested restore.

- Accessibility: WCAG 2.1 AA on web; platform accessibility features on mobile.

- Internationalization: English only at launch, with text and currency formats ready for more languages.

- Observability: structured logs, error tracking, basic product analytics with consent.

- Quality: automated tests for the core flows (verification, jobs, applications, expiry), staging environment, continuous integration.


## 10. Platforms and technical approach (recommended, Claude Code to confirm)

- One backend API with a published API contract (OpenAPI), used by web and mobile.

- Web: responsive React app (Next.js).

- Mobile: React Native with Expo for iOS and Android, sharing types and API client code with web.

- Backend: TypeScript on Node.js, PostgreSQL as the main database, Redis for queues, rate limits, and caching, S3-compatible storage for images.

- Search: PostgreSQL full-text search for MVP with an upgrade path to a dedicated search engine.

- Background jobs: expiry of applications, reminders for pending approvals, digest emails, auto-close of jobs.

- Messaging: push through FCM and APNs, email through a transactional provider.

- Delivery order inside each phase: API first, then web, then mobile, so each phase ships on all three platforms.


## 11. Phasing

- Phase 0, foundation: repository, environments, CI, authentication, design system, taxonomy lists.

- Phase 1, core trust and hiring: accounts, employee profiles and resume, company profiles and verification, employment approval workflow, company policies, follow, jobs, job search, applications with status and 30-day expiry, notifications, basic moderation and admin.

- Phase 2, content: experience diaries, achievement posts, comments and likes, company blogs, feed, post search.

- Phase 3, richness and growth: team photos with tagging, follow suggestions, saved jobs, metrics dashboard, preparation for more industries.

Note: company policies were moved into Phase 1 because they are central to the profile’s current-job block and are low effort.


## 12. Key acceptance criteria

- Employment approval. Given an employee adds a company entry, when the company Admin approves it, then the entry shows Verified on the profile and the employee is notified. If there is no response in 14 days, the entry shows Not verified by company.

- Salary required. Given a recruiter publishes a job without a salary range or visa fields, then publishing is blocked with clear messages.

- Apply and track. Given an employee applies, then the company is notified, and the employee sees Applied on the job page and each later change with its date.

- 30-day expiry. Given an application has no final status 30 days after submission, then it becomes Expired and the applicant is notified. Shortlisting restarts the timer.

- Finalized job. Given a recruiter marks a job Finalized, then it no longer appears in any search, and active applicants are notified and see Position finalized.

- Open to work privacy. Given an employee has Open to work on, then no member of their current employer can see it, while Recruiters of other companies can.

- Tag consent. Given a company tags a person in a team photo, then the person is notified and can remove the tag.

- Company authority. Given a user without a verified entry at a company, they cannot be granted a role in that company.


## 13. Assumptions and open items to confirm

- A1: Jobs auto-close after 60 days unless renewed.

- A2: Moving an application to Shortlisted or Interview restarts the 30-day timer.

- A3: Staffing agencies may post jobs for clients, labelled Direct or On behalf of a client, and may tag the client company. Agencies are not manually reviewed (decided 17 Dec 2026).

- A4: Maximum salary may be at most 2 times the minimum (configurable).

- A5: Posting limits: 2 diary posts per day for employees, 2 feed posts per day for companies (decided 17 Dec 2026).

- A6: Minimum age is 16 (decided 17 Dec 2026).

- A7: Recruiters see the applicant's latest profile, not a snapshot from the time of applying (decided 17 Dec 2026).

- A8: Product name, branding, and the first set of topics, roles, and skills still need to be defined.

- A9: Who staffs moderation and the admin console at launch.


## 14. Kickoff prompt for Claude Code

Copy this into Claude Code together with this document (save it in the repository as docs/BRD.md):

Read docs/BRD.md fully. Before writing code, do the following: (1) list any ambiguities or conflicts you find, (2) propose the repository structure, tech stack, and data schema, and (3) give a phased build plan that starts with Phase 0 and Phase 1. Wait for my approval. Then build in small steps. After each step, show how to run and test it, and keep an updated CLAUDE.md with the stack, commands, and conventions. Do not build anything marked out of scope. Ask me when a requirement is unclear instead of guessing.
