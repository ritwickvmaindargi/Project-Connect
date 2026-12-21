# Free hosted demo

Three free services, each signed into with GitHub:

| Part | Host | Notes |
|---|---|---|
| Web (Next.js, `apps/web`) | Vercel Hobby | Proxies `/api/*` to the API, so the login cookie stays first-party |
| API (Fastify, `apps/api`) | Render free web service (`render.yaml`) | Kept awake by a GitHub Actions ping every 5 minutes (see below); without it, it sleeps after ~15 idle minutes |
| Database | Neon free Postgres | Pooled or direct connection string both work |

Redis is optional and left out: rate limits fall back to memory, and the scheduled sweeps worker does not run.
Emails (verification links, password resets, work-email codes) go through [Resend](https://resend.com) when `RESEND_API_KEY` is set in Render. Render's free plan blocks SMTP ports, so `SMTP_URL` does not work there. Without a key, or if a send fails, emails are stored in the `dev_outbox` table and the Render log shows `[mail] ... failed`. The live site has no demo accounts (removed 21 Dec, DECISIONS LV1-LV5).

### Email with Resend
1. Sign up at resend.com, add the domain `procohort.com` (region: any), and add the DNS records it shows in Vercel > Domains > procohort.com (DKIM `resend._domainkey` TXT, `send` MX and `send` SPF TXT). Click Verify in Resend.
2. In Resend > API Keys, create a key with Sending access.
3. In Render > connect-api > Environment, add `RESEND_API_KEY` = that key. `MAIL_FROM` defaults to `Cohort <no-reply@procohort.com>`.

### Keeping the API awake
`.github/workflows/keep-api-awake.yml` calls `GET /ping` every 5 minutes, so visitors never wait for the API to wake up.
- Cost: free. The repository is public, so GitHub Actions minutes are free; on a private repository this would use about 9,000 of the 2,000 free minutes a month, so switch to a free external pinger such as UptimeRobot then.
- Render hours: awake all month is at most 744 of the workspace's 750 free hours. Adding a second free Render service would run out, and Render then suspends all free services until the next month.
- Neon: `/ping` and Render's health check (`healthCheckPath: /ping`) skip the database, and the API closes idle database connections after 60 seconds, so Neon still scales to zero when nobody uses the site (Neon free allows 100 compute hours a month; awake all month would need about 186).
- `/health` still checks the database, for looking into an outage.
- Scheduled workflows run only from `main`, and GitHub pauses them after 60 days without a commit. Run it by hand under Actions > Keep API awake > Run workflow.

## Steps
1. **Neon**: create a project, copy its connection string.
2. **Render**: New > Blueprint, pick this repo. When asked, set `DATABASE_URL` to the Neon string and `WEB_ORIGIN` to the web address (now https://procohort.com) (any value first, fix it after step 3). On every start the API runs migrations and loads the taxonomy lists (`pnpm --filter @connect/api start:demo`; despite the name it no longer loads demo data).
3. **Vercel**: import this repo, Root Directory `apps/web`, add env var `API_URL` = the Render address (e.g. `https://connect-api.onrender.com`). Set the production branch to `phase-1` under Settings > Environments, then redeploy.
4. Back in Render, set `WEB_ORIGIN` to the web address (now https://procohort.com).

Demo logins exist only in a local database seeded with `pnpm db:seed -- --demo` (see README).
