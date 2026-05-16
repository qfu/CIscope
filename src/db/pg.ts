import { Pool } from "pg";
import type { Database, QueryResult } from "./database";

export function newPgDatabase(connectionString: string): Database {
  const pool = new Pool({ connectionString });
  return {
    async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
      const res = await pool.query(sql, params as any[]);
      return { rows: res.rows };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
  };
}
