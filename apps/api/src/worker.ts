/** Background worker: runs the time-based sweeps on a BullMQ repeatable job (Redis), or a timer without Redis. */
import { Queue, Worker } from "bullmq";
import { config } from "./config.js";
import { createDb } from "./db/index.js";
import { MAIL_PAUSE_MS, runAllSweeps } from "./sweeps.js";

const sql = createDb();
const EVERY_MS = 5 * 60_000;

async function tick() {
  const r = await runAllSweeps(sql, new Date(), MAIL_PAUSE_MS);
  console.log(JSON.stringify({ msg: "sweeps", at: new Date().toISOString(), ...r }));
}

if (config.redisUrl) {
  const connection = { url: config.redisUrl };
  const queue = new Queue("sweeps", { connection });
  await queue.upsertJobScheduler("every-5-minutes", { every: EVERY_MS }, { name: "sweep" });
  new Worker("sweeps", tick, { connection, concurrency: 1 });
  console.log("worker: sweeps scheduled via BullMQ");
} else {
  await tick();
  setInterval(() => tick().catch(console.error), EVERY_MS);
  console.log("worker: REDIS_URL not set, using an in-process timer");
}
