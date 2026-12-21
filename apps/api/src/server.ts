import { buildApp } from "./app.js";
import { config } from "./config.js";
import { createDb } from "./db/index.js";

const db = createDb();
const app = await buildApp({ db });
await app.listen({ port: config.port, host: "0.0.0.0" });
console.log(`API on http://localhost:${config.port}  (docs at /docs)`);
