# Hosting

Three services, each signed into with GitHub. Only Render is paid:

| Part | Host | Notes |
|---|---|---|
| Web (Next.js, `apps/web`) | Vercel Hobby | Proxies `/api/*` to the API, so the login cookie stays first-party |
| API (Fastify, `apps/api`) | Render paid web service, $7 a month (`render.yaml`) | Always on |
| Database | Neon free Postgres | Pooled or direct connection string both work |

Redis is optional and left out: rate limits fall back to memory, and the API runs the timed tasks itself (see below).

### Timed tasks
The API expires applications after 30 days, closes company jobs after 60, and sends reminders. It does this 90 seconds after each start and then every hour. The Render log shows a `"msg":"sweeps"` line with counts for each run.
- Their emails go out at most 25 in any 24 hours; the rest wait for the next day. To change that, set `TIMED_EMAILS_DAILY_MAX` in Render.
- `SWEEPS=off` stops the timed tasks. If `REDIS_URL` is set, the API leaves them to the separate worker (`pnpm --filter @connect/api worker`).
Emails (verification links, password resets, work-email codes) go through [Resend](https://resend.com) when `RESEND_API_KEY` is set in Render. Render's free plan blocks SMTP ports, so `SMTP_URL` does not work there. Without a key, or if a send fails, emails are stored in the `dev_outbox` table and the Render log shows `[mail] ... failed`. The live site has no demo accounts (removed 21 Dec, DECISIONS LV1-LV5).

### Email with Resend
1. Sign up at resend.com, add the domain `procohort.com` (region: any), and add the DNS records it shows in Vercel > Domains > procohort.com (DKIM `resend._domainkey` TXT, `send` MX and `send` SPF TXT). Click Verify in Resend.
2. In Resend > API Keys, create a key with Sending access.
3. In Render > connect-api > Environment, add `RESEND_API_KEY` = that key. `MAIL_FROM` defaults to `Cohort <no-reply@procohort.com>`.
4. Reported posts are emailed to thatritwick@gmail.com. To change the address, set `REPORTS_EMAIL` in the same place (set it to empty to stop these emails).
5. Job alerts go to members once a day, at most 50 emails in all. To change that, set `JOB_ALERTS_DAILY_MAX`; `JOB_ALERTS=off` stops them.

### Always on, and the database's free hours
The API is on Render's paid plan (since 29 Dec), so it does not sleep and needs no wake-up pings.
- Neon: Render's health check (`healthCheckPath: /ping`) skips the database, and the API closes idle database connections after 60 seconds, so Neon still scales to zero when nobody uses the site (Neon free allows 100 compute hours a month; awake all month would need about 186).
- `/health` still checks the database, for looking into an outage.

### Moving the API and database to another region
Neither Render nor Neon can change a region in place, so both are created again (Ritwick chose Singapore, 29 Dec).
1. Suspend `connect-api` in Render, so nothing is written during the copy. The site is down from here to step 4.
2. In Neon, use Import Data with the current **direct** connection string (no `-pooler`), creating the new project in AWS Singapore. Make the `import` branch the default.
3. In Render, New > Blueprint, this repo, branch `phase-1`, Blueprint Path `render-singapore.yaml`. Paste the values it asks for, with `DATABASE_URL` = the new Neon string.
4. In Vercel, set `API_URL` to the new Render address and the function region to Singapore, then redeploy.

To go back, resume `connect-api` and restore `API_URL`. Anything written after step 4 exists only in the new database.

## Steps
1. **Neon**: create a project, copy its connection string.
2. **Render**: New > Blueprint, pick this repo. `render.yaml` names no plan, so a new service starts on the paid $7 plan; to change the plan later, use the service's Compute page in Render. When asked, set `DATABASE_URL` to the Neon string and `WEB_ORIGIN` to the web address (now https://procohort.com) (any value first, fix it after step 3). On every start the API runs migrations and loads the taxonomy lists (`pnpm --filter @connect/api start:demo`; despite the name it no longer loads demo data).
3. **Vercel**: import this repo, Root Directory `apps/web`, add env var `API_URL` = the Render address (e.g. `https://connect-api.onrender.com`). Set the production branch to `phase-1` under Settings > Environments, then redeploy.
4. Back in Render, set `WEB_ORIGIN` to the web address (now https://procohort.com).

Demo logins exist only in a local database seeded with `pnpm db:seed -- --demo` (see README).
