# Decisions and assumptions

Status of the open items in docs/BRD.md section 13, plus choices made while building Phase 0 and 1.
Items marked **Guess** were not in the BRD and need the product owner's confirmation.

## Stack (BRD s.10)

| Area | Choice | Notes |
|---|---|---|
| Monorepo | pnpm workspaces: `apps/api`, `apps/web`, `packages/shared` | Expo app will be `apps/mobile`, sharing `packages/shared`. |
| API | Node 22, TypeScript, Fastify 5 | Zod schemas in `packages/shared` validate requests and generate the OpenAPI contract (`docs/openapi.json`, live at `/docs`). |
| Database | PostgreSQL 16, plain SQL migrations, `postgres` (postgres.js) client | No ORM: queries are explicit SQL; full-text and trigram search for MVP (SRCH). |
| Queues, rate limits | Redis: BullMQ for scheduled sweeps, `@fastify/rate-limit` store | Both fall back to in-process when `REDIS_URL` is empty. |
| Auth | Email + password (argon2id), Google ID token; opaque server-side sessions | Cookie `sid` (httpOnly, SameSite=Lax) for web plus CSRF header; `Authorization: Bearer` for mobile. |
| Email | Nodemailer over SMTP; without `SMTP_URL` emails go to the `dev_outbox` table | Pick a transactional provider before launch. |
| Web | Next.js 16 (App Router), React 19, Tailwind 4 | Browser calls the API via `/api/*` rewrite so cookies stay first-party. |
| Mobile | Deferred until after Phase 1 web | Same API; push notifications arrive with it. |

## BRD open items (s.13)

| # | Item | Status in the build |
|---|---|---|
| A1 | Jobs auto-close after 60 days unless renewed | Built as written (`jobs.expires_at`, Renew button, nightly sweep). |
| A2 | Shortlisted / Interview restart the 30-day timer | Built as written. |
| A3 | Agencies label jobs Direct / On behalf of client; agencies manually reviewed | Built: domain verification puts agencies in Under review; Platform Admin approves. |
| A4 | Max salary ≤ 2 × min | Built, configurable via `SALARY_MAX_RATIO`. |
| A5 | Posting limits | Phase 2 (posts). |
| A6 | Minimum age 18 | Built (sign-up checkbox, consent record). |
| A7 | Recruiters see a snapshot taken at apply time | Built. |
| A8 | Product name, topics, roles, skills | **Placeholder**: "Connect"; starter lists in `apps/api/src/db/taxonomy.ts`, editable in the admin console. |
| A9 | Who staffs moderation | Open. Platform roles exist (Moderator, Admin); seed creates `admin@connect.local` in dev only. |

## Guesses made during the build

- **D1 Founding Owner.** The person who creates a company enters their own title and start date. When they confirm the work-email code on the company domain, the company is verified and their own entry is verified "via work email" (no other approver exists yet).
- **D2 Company roles need two proofs.** A verified current employment entry and a confirmed work email on the company domain. "Join a company" (COM-04) = add an employment entry there; Admins then grant roles.
- **D3 Leaving a company ends company roles**, except the last Owner, who stays until ownership is transferred (logged in the audit trail).
- **D4 Self-approval is blocked**: an Admin cannot decide on their own entry (except D1).
- **D5 Declined corrections**: if an employee declines a company's proposed correction, the entry stays pending and returns to the company's queue; the 14-day clock keeps running.
- **D6 Disputed exits**: the company either keeps the exit (Approve) or withdraws it (Reject, entry becomes current again). No platform arbitration yet.
- **D7 Unverified companies**: employees can still add entries; they time out to Not verified by company after 14 days if the company never verifies.
- **D8 Contact sharing on apply**: the application snapshot includes the applicant's email and phone so the hiring company can contact them. Elsewhere contact details stay private (EMP-08).
- **D9 Members cannot apply to their own company's jobs.** Applying to your current employer through another company's (agency) job is allowed.
- **D10 Open to work visibility**: visible to Recruiter/Admin/Owner members of any *verified* company, except anyone who is a member of, or currently employed at, one of the person's current employers.
- **D11 Auto-closed jobs** move active applications to Position finalized.
- **D12 Notifications**: in-app for every event; email on by default for workflow events, off for new followers. Push is stored as a preference only until mobile ships. Email digest (APP-07 option) is not built yet: emails are per event.
- **D13 Account deletion** anonymises the user, withdraws active applications, strips contact details from application snapshots, and is blocked while the user is a company's only Owner.

## Not in this build (Phase 1 gaps to schedule)

- Avatar and logo upload (needs S3-compatible storage; fields exist).
- Two-factor authentication (ACC-05, Should).
- Invite a company that is not on the platform (COM-08, Should).
- Email digest for application notifications (APP-07 option).
- Automated text filters / spam detection beyond rate limits (MOD-02/04).
- Metrics dashboard (ADM-04, Should).
- Mobile apps and push (planned right after Phase 1 web).
