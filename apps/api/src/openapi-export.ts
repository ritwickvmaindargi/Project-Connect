/** Writes the OpenAPI contract to docs/openapi.json (used by web and, later, the mobile client). */
import { writeFile } from "node:fs/promises";
import { buildApp } from "./app.js";
import { createDb } from "./db/index.js";

const db = createDb();
const app = await buildApp({ db, logger: false, rateLimit: false });
await app.ready();
const spec = app.swagger();
await writeFile(new URL("../../../docs/openapi.json", import.meta.url), JSON.stringify(spec, null, 2));
console.log(`wrote docs/openapi.json (${Object.keys((spec as any).paths).length} paths)`);
await app.close();
await db.end();
