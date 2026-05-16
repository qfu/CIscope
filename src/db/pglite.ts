import { PGlite } from "@electric-sql/pglite";
import type { Database, QueryResult } from "./database";

export function newPgliteDatabase(): Database {
  const pg = new PGlite();
  return {
    async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
      const res = await pg.query(sql, params);
      return { rows: res.rows as any[] };
    },
    async exec(sql: string): Promise<void> {
      await pg.exec(sql);
    },
  };
}
