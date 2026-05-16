// test/github/ownership.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import { upsertAccount, upsertRepo } from "../../src/db/repositories";
import { repoBelongsToInstallation } from "../../src/github/ownership";
import type { Database } from "../../src/db/database";

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
  await upsertAccount(db, { installationId: 7, owner: "acme" });
  await upsertRepo(db, {
    fullName: "acme/app",
    installationId: 7,
    isPrivate: true,
    defaultBranch: "main",
  });
});

describe("repoBelongsToInstallation", () => {
  it("true when the repo is owned by the installation", async () => {
    expect(await repoBelongsToInstallation(db, 7, "acme/app")).toBe(true);
  });
  it("false when the repo belongs to a different installation", async () => {
    expect(await repoBelongsToInstallation(db, 99, "acme/app")).toBe(false);
  });
  it("false when the repo is unknown", async () => {
    expect(await repoBelongsToInstallation(db, 7, "acme/ghost")).toBe(false);
  });
});
