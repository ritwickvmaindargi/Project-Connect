import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type Sql } from "../src/db/index.js";

// An API whose database cannot be reached: /ping must still answer, /health must not.
let app: FastifyInstance;
let sql: Sql;
beforeAll(async () => {
  sql = createDb("postgres://nobody:nothing@127.0.0.1:1/none");
  app = await buildApp({ db: sql, logger: false, rateLimit: false });
});
afterAll(async () => { await app.close(); await sql.end({ timeout: 0 }); });

describe("keep-alive ping", () => {
  it("answers /ping without touching the database, so pings don't keep Neon awake", async () => {
    const r = await app.inject({ method: "GET", url: "/ping" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
  });

  it("still checks the database on /health", async () => {
    const r = await app.inject({ method: "GET", url: "/health" });
    expect(r.statusCode).toBe(500);
  });
});
