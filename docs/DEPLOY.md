# Free hosted demo

Three free services, each signed into with GitHub:

| Part | Host | Notes |
|---|---|---|
| Web (Next.js, `apps/web`) | Vercel Hobby | Proxies `/api/*` to the API, so the login cookie stays first-party |
| API (Fastify, `apps/api`) | Render free web service (`render.yaml`) | Sleeps after ~15 idle minutes; a GitHub Actions ping wakes it hourly 7 AM-12 AM IST (see below) |
| Database | Neon free Postgres | Pooled or direct connection string both work |

Redis is optional and left out: rate limits fall back to memory, and the API runs the timed tasks itself (see below).

### Timed tasks
The API expires applications after 30 days, closes company jobs after 60, and sends reminders. It does this 90 seconds after each start and then every hour while awake; a sleeping API catches up at its next hourly wake-up. The Render log shows a `"msg":"sweeps"` line with counts for each run.
- Their emails go out at most 25 in any 24 hours; the rest wait for the next day. To change that, set `TIMED_EMAILS_DAILY_MAX` in Render.
- `SWEEPS=off` stops the timed tasks. If `REDIS_URL` is set, the API leaves them to the separate worker (`pnpm --filter @connect/api worker`).
Emails (verification links, password resets, work-email codes) go through [Resend](https://resend.com) when `RESEND_API_KEY` is set in Render. Render's free plan blocks SMTP ports, so `SMTP_URL` does not work there. Without a key, or if a send fails, emails are stored in the `dev_outbox` table and the Render log shows `[mail] ... failed`. The live site has no demo accounts (removed 21 Dec, DECISIONS LV1-LV5).

### Email with Resend
1. Sign up at resend.com, add the domain `procohort.com` (region: any), and add the DNS records it shows in Vercel > Domains > procohort.com (DKIM `resend._domainkey` TXT, `send` MX and `send` SPF TXT). Click Verify in Resend.
2. In Resend > API Keys, create a key with Sending access.
3. In Render > connect-api > Environment, add `RESEND_API_KEY` = that key. `MAIL_FROM` defaults to `Cohort <no-reply@procohort.com>`.
4. Reported posts are emailed to thatritwick@gmail.com. To change the address, set `REPORTS_EMAIL` in the same place (set it to empty to stop these emails).
5. Job alerts go to members once a day, at most 50 emails in all. To change that, set `JOB_ALERTS_DAILY_MAX`; `JOB_ALERTS=off` stops them.

### Keeping the API awake
`.github/workflows/keep-api-awake.yml` calls `GET /ping` once an hour from 7 AM to 12 AM India time (18 pings a day). Each ping keeps the API awake for about 15 minutes, so a visitor can still wait about a minute at other times. To keep it awake all the time, change the schedule to every 5 minutes (`*/5 * * * *`).
- Cost: free (public repository). On a private repository the hourly schedule uses about 560 of the 2,000 free Actions minutes a month.
- Render hours: at most 750 free hours per workspace a month. The hourly schedule plus real visits stays well under; even awake all month is 744. Adding a second free Render service could run out, and Render then suspends all free services until the next month.
- Neon: `/ping` and Render's health check (`healthCheckPath: /ping`) skip the database, and the API closes idle database connections after 60 seconds, so Neon still scales to zero when nobody uses the site (Neon free allows 100 compute hours a month; awake all month would need about 186).
- `/health` still checks the database, for looking into an outage.
- Scheduled workflows run only from `main`, and GitHub pauses them after 60 days without a commit. Run it by hand under Actions > Keep API awake > Run workflow.

## Steps
1. **Neon**: create a project, copy its connection string.
2. **Render**: New > Blueprint, pick this repo. `render.yaml` names no plan, so a new service starts on the paid $7 plan; to change the plan later, use the service's Compute page in Render. When asked, set `DATABASE_URL` to the Neon string and `WEB_ORIGIN` to the web address (now https://procohort.com) (any value first, fix it after step 3). On every start the API runs migrations and loads the taxonomy lists (`pnpm --filter @connect/api start:demo`; despite the name it no longer loads demo data).
3. **Vercel**: import this repo, Root Directory `apps/web`, add env var `API_URL` = the Render address (e.g. `https://connect-api.onrender.com`). Set the production branch to `phase-1` under Settings > Environments, then redeploy.
4. Back in Render, set `WEB_ORIGIN` to the web address (now https://procohort.com).

Demo logins exist only in a local database seeded with `pnpm db:seed -- --demo` (see README).
