import { buildApp } from "./app.js";
import { config } from "./config.js";
import { createDb } from "./db/index.js";
import { startJobAlertTimer } from "./lib/job-alerts.js";
import { startImportTimer } from "./lib/job-import.js";
import { startSweepTimer } from "./sweeps.js";

const db = createDb();
const app = await buildApp({ db });
await app.listen({ port: config.port, host: "0.0.0.0" });
console.log(`API on http://localhost:${config.port}  (docs at /docs)`);
// Real jobs from career boards, once a day per board (DECISIONS JI8). The free host has no separate worker, so it runs here.
if (process.env.JOB_IMPORT !== "off") startImportTimer(db);
// 30-day application expiry, 60-day job close, reminders and unanswered referrals (DECISIONS TT1). With Redis, the separate worker does this.
if (process.env.SWEEPS !== "off" && !config.redisUrl) startSweepTimer(db);
// Job alert emails, once a day per member (DECISIONS JA4).
if (process.env.JOB_ALERTS !== "off") startJobAlertTimer(db);
