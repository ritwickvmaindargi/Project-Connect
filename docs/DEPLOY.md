# Free hosted demo

Three free services, each signed into with GitHub:

| Part | Host | Notes |
|---|---|---|
| Web (Next.js, `apps/web`) | Vercel Hobby | Proxies `/api/*` to the API, so the login cookie stays first-party |
| API (Fastify, `apps/api`) | Render free web service (`render.yaml`) | Sleeps after ~15 idle minutes; first visit after that takes about a minute |
| Database | Neon free Postgres | Pooled or direct connection string both work |

Redis is optional and left out: rate limits fall back to memory, and the scheduled sweeps worker does not run.
Emails are not sent (no `SMTP_URL`); they are stored in the `dev_outbox` table. The live site has no demo accounts (removed 21 Dec, DECISIONS LV1-LV4).

## Steps
1. **Neon**: create a project, copy its connection string.
2. **Render**: New > Blueprint, pick this repo. When asked, set `DATABASE_URL` to the Neon string and `WEB_ORIGIN` to the web address (now https://procohort.com) (any value first, fix it after step 3). On every start the API runs migrations and loads the taxonomy lists (`pnpm --filter @connect/api start:demo`; despite the name it no longer loads demo data).
3. **Vercel**: import this repo, Root Directory `apps/web`, add env var `API_URL` = the Render address (e.g. `https://connect-api.onrender.com`). Set the production branch to `phase-1` under Settings > Environments, then redeploy.
4. Back in Render, set `WEB_ORIGIN` to the web address (now https://procohort.com).

Demo logins exist only in a local database seeded with `pnpm db:seed -- --demo` (see README).
