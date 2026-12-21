import postgres from "postgres";
import { config } from "../config.js";

export type Sql = postgres.Sql<{}>;
export type Tx = postgres.TransactionSql<{}>;
/** Either the pool or a transaction; most service functions accept both. */
export type Db = Sql | Tx;

export function createDb(url = config.databaseUrl): Sql {
  // Pooled connections (PgBouncer, e.g. Neon "-pooler" hosts) cannot use prepared statements.
  const pooled = /-pooler\.|pgbouncer=true/.test(url);
  return postgres(url, {
    max: 10,
    // Close idle connections so Neon can scale to zero when nobody is using the site.
    idle_timeout: 60,
    prepare: !pooled,
    onnotice: () => {},
    transform: { undefined: null },
    types: {
      // Keep SQL dates as 'YYYY-MM-DD' strings and bigints as numbers (salaries fit easily).
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}
