# Cohort: professional network and hiring platform

A professional network and hiring platform where work history is verified by companies, every job states salary and visa terms, and applicants always see where their application stands. See `docs/BRD.md`.

This repository holds **Phase 0 (foundation)** and **Phase 1 (trust and hiring)**: accounts, profiles, company verification, the employment approval workflow, company policies, follow, jobs and job search, applications with 30-day expiry, notifications, and basic moderation and admin. Web first; mobile (Expo) follows on the same API.

## Run it locally
Requires Node 22, pnpm, and Postgres 16 + Redis (via `docker compose up -d`, or local installs).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm db:migrate
pnpm db:seed -- --demo        # taxonomy lists + demo accounts
pnpm dev:api                  # API on :4000, OpenAPI docs at http://localhost:4000/docs
pnpm dev:worker               # background sweeps
pnpm dev:web                  # web on :3000
```

Demo accounts (password `password1234`): `admin@connect.local` (Platform Admin), `owner@acme.test` (Owner of verified Acme Software), `recruiter@acme.test` (Recruiter), `asha@example.com` (job seeker with a pending entry), `fresher@example.com`.

Without SMTP configured, emails (verification links, work-email codes) are printed by the API and stored in the `dev_outbox` table.

## Tests
```bash
createdb connect_test   # once
pnpm --filter @connect/api test
```
The suite covers every acceptance criterion in BRD s.12 except tag consent (Phase 3).

See `CLAUDE.md` for conventions and `docs/DECISIONS.md` for assumptions awaiting confirmation.
