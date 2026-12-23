import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import type { Sql } from "../src/db/index.js";
import { seedTaxonomy } from "../src/db/seed.js";
import { setup, TEST_DB } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });

describe("starting the API (DECISIONS SW1)", () => {
  it("re-checks the role, skill and city lists in a handful of database calls, and restores what is missing", async () => {
    const count = async () => (await ctx.sql`SELECT (SELECT count(*) FROM roles) + (SELECT count(*) FROM skills) + (SELECT count(*) FROM topics) + (SELECT count(*) FROM cert_catalog) + (SELECT count(*) FROM locations) AS n`)[0].n;
    const before = await count();
    await ctx.sql`DELETE FROM skills WHERE name = 'Kubernetes'`;
    let calls = 0;
    const counted = postgres(TEST_DB, { max: 1, debug: (_c, query) => { if (/INSERT INTO/.test(query)) calls++; } });
    await seedTaxonomy(counted as unknown as Sql);
    await counted.end();
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(10);
    expect(await count()).toBe(before);
    expect((await ctx.sql`SELECT industry FROM skills WHERE name = 'Kubernetes'`)[0].industry).toBe("it");
  });
});
