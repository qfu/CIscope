// test/db/accountBilling.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import type { Database } from "../../src/db/database";
import { upsertAccount } from "../../src/db/repositories";
import {
  getAccountBilling,
  setSubscription,
} from "../../src/db/repositories";

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
  await upsertAccount(db, { installationId: 7, owner: "acme" });
});

describe("account billing helpers", () => {
  it("returns default billing for a new account", async () => {
    const b = await getAccountBilling(db, 7);
    expect(b).toEqual({ subscriptionStatus: "none", trialEnd: null });
  });

  it("returns null for an unknown installation", async () => {
    expect(await getAccountBilling(db, 999)).toBeNull();
  });

  it("sets subscription status and trial end", async () => {
    const end = new Date("2026-06-01T00:00:00.000Z");
    await setSubscription(db, 7, "active", end);
    const b = await getAccountBilling(db, 7);
    expect(b!.subscriptionStatus).toBe("active");
    expect(b!.trialEnd!.toISOString()).toBe("2026-06-01T00:00:00.000Z");
  });
});
