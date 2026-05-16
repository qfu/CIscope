// test/db/migrate.test.ts
import { describe, it, expect } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";

describe("migrate", () => {
  it("creates all tables idempotently", async () => {
    const db = newPgliteDatabase();
    await migrate(db);
    await migrate(db); // idempotent
    const res = await db.query(
      "select table_name from information_schema.tables where table_schema='public' order by table_name",
    );
    const names = res.rows.map((r) => r.table_name);
    expect(names).toEqual([
      "accounts",
      "findings",
      "repos",
      "workflow_jobs",
      "workflow_runs",
    ]);
  });
});
