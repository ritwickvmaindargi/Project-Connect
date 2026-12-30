# Cohort: professional network and hiring platform

Requirements: `docs/BRD.md` (source of truth). Decisions and guesses: `docs/DECISIONS.md`. API contract: `docs/openapi.json`.
Current scope: Phase 0 (foundation), Phase 1 (trust and hiring), Phase 2 (content: diaries, achievements, blogs, comments, likes, feed, post search) and Phase 3 (pictures and team photos, off-topic flags, certification list and must-have certifications, saved jobs, follow suggestions), plus Courses (platform courses: chapters, timed exam, badges, certificates; no payments yet) and direct messages between people who follow each other (DECISIONS DM1-DM8; overrides the BRD's "no DMs"). Do not build items the BRD marks out of scope.

## Layout
- `packages/shared` – enums, limits, zod request schemas, `publishProblems` (job publish rules), display labels. Single file on purpose.
- `apps/api` – Fastify API. `src/modules/*` = routes per area (`posts.ts` = content, feed, team photos, off-topic flags; `media.ts` = image uploads; `discovery.ts` = saved jobs and follow suggestions; `courses.ts` = Courses tab, chapters, exam, certificates; `courses-admin.ts` = course editor; `messages.ts` = direct messages between mutual followers; `talent.ts` = Find candidates (Open to work search) and interview invitations, DECISIONS TS1-TS8; `platform-jobs.ts` = jobs listed by the platform itself, "Listed by Connect", DECISIONS LJ1-LJ8; `job-sources.ts` + `lib/job-import.ts` = real jobs read daily from employers' public career boards (Greenhouse, Lever, Ashby, SmartRecruiters), DECISIONS JI1-JI9; `job-alerts.ts` + `lib/job-alerts.ts` = daily job alert emails, DECISIONS JA1-JA7; `referrals.ts` + `lib/referrals.ts` = referrals from verified colleagues, DECISIONS RF1-RF10; `profile-views.ts` = who viewed your profile, DECISIONS PV1-PV8; `seo.ts` + `lib/google.ts` = role and city job pages, sitemap data, the "Show my profile on Google" switch, DECISIONS GS1-GS10); `src/lib/*` = auth, notify, profile privacy, company roles, audit, `posts.ts` (posting roles, daily limits, feed visibility, post shaping); `lib/reply-score.ts` = how often and how fast a company answers applicants, computed live, DECISIONS RP1-RP7; `lib/rejections.ts` = the reason, missing skills and course suggestions on rejected applications, DECISIONS RJ1-RJ8; `lib/fit.ts` = "How well do I fit?" (job skills against profile skills), DECISIONS HF1-HF7; `src/sweeps.ts` = time-based transitions; `src/db/migrations/*.sql` = schema.
- `apps/web` – Next.js App Router, client components calling `/api/*` (rewritten to the API). UI kit in `src/components/ui.tsx`. Pages search engines read (`/`, jobs, companies, courses, people, posts, certificates, blog) have a server `page.tsx` that sets the title and loads data for visitors through `lib/public-page.tsx`, and a client `*View.tsx` that starts from it (`Seed.tsx`). Build links with `lib/links.ts`; add new private pages to the noindex list in `next.config.ts`.
- `apps/android` – Android app: opens procohort.com full screen (Trusted Web Activity), DECISIONS AP1-AP8, build and signing steps in its README. Signed-in phone screens use the `TabBar` in `Nav.tsx`; `public/sw.js` only serves the offline page.

## Commands
```
docker compose up -d            # Postgres + Redis (or use local services)
cp apps/api/.env.example apps/api/.env
pnpm install
pnpm db:migrate && pnpm db:seed -- --demo   # --demo also adds sample posts once
pnpm dev:api    # http://localhost:4000, docs at /docs
pnpm dev:worker # sweeps: expiry, reminders, auto-close
pnpm dev:web    # http://localhost:3000
pnpm --filter @connect/api test   # needs a connect_test database (TEST_DATABASE_URL)
pnpm typecheck
pnpm openapi    # regenerate docs/openapi.json after API changes
```

## Conventions
- Validate every request with a schema from `packages/shared` via `parse()`; pass the same schema to `doc()` for OpenAPI.
- Authorise in the handler: `requireUser` / `requireVerified` / `requirePlatform`, and `requireCompanyRole(db, user, companyId, min)` for company actions. `requireVerifiedCompany` for approve/publish (COM-03).
- Admin and moderator accounts are console-only (DECISIONS S1-S4): `staffMayCall()` in `lib/auth.ts` lists what they may call outside `/admin`; a new member action needs nothing, a new staff action outside `/admin` must be added there. People queries exclude `platform_role <> 'user'`. In the web app use `isStaff(me)` to hide member actions.
- Any change to an employment entry goes through `updateEntry()` so it lands in the audit log (VER-07). Admin actions call `audit()`.
- Notify through `notify()` (respects per-event preferences); never insert notifications directly.
- Time-based rules live in `sweeps.ts` and take `now` so tests can move the clock.
- Writes that touch several tables run in `db.begin()`.
- Posts: check daily limits inside `db.begin()` after the advisory lock (`assertDiaryQuota` / `assertCompanyQuota`). Feed and list queries use `postFrom()` + `visibleTo()` so blocks, mutes and suspensions apply everywhere; shape output with `shapePosts()`.
- Tests hit a real Postgres (`apps/api/test`). Each BRD acceptance criterion has a test; keep it that way.
- SQL `date` columns are returned as `YYYY-MM-DD` strings.
- Courses: exam scoring happens only on the server; never send `correct` to learners. Course times use the database clock (`now()`), so tests move time by editing rows.
- Companies are verified only by an email at their own domain: `lib/company-domain.ts` refuses free mail providers and websites on another domain (DECISIONS SF3-SF6).
- Linking Google or LinkedIn to an existing account goes through `linkByVerifiedEmail()` in `modules/auth.ts`, which removes the old password and sessions when the email was never confirmed (SF1).
- Images go through `storeImage()` (lib/media.ts): never store an upload without re-encoding it. Uploads are raw request bodies with an image Content-Type.
