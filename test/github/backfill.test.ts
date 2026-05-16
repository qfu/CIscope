// test/github/backfill.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { FakeGitHubClient } from "../../src/github/client";
import { backfillRepo } from "../../src/github/backfill";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import { getRunsForRepo, getJobsForRepo, upsertRepo } from "../../src/db/repositories";
import type { Database } from "../../src/db/database";
import type { RawWorkflowRun, RawWorkflowJob } from "../../src/github/rawTypes";

const run: RawWorkflowRun = {
  id: 1, name: "ci", head_branch: "feature", event: "push",
  status: "completed", conclusion: "success",
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:05:00Z",
  run_attempt: 1,
};
const job: RawWorkflowJob = {
  id: 11, run_id: 1, name: "build", status: "completed", conclusion: "success",
  started_at: "2026-05-01T00:00:00Z", completed_at: "2026-05-01T00:05:00Z",
  labels: ["ubuntu-latest"], run_attempt: 1,
};

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
  await upsertRepo(db, {
    fullName: "acme/app", installationId: 1, isPrivate: true, defaultBranch: "main",
  });
});

describe("backfillRepo", () => {
  it("pulls runs and jobs via the client and persists them", async () => {
    const client = new FakeGitHubClient({
      "acme/app": { runs: [run], jobs: { 1: [job] } },
    });
    const count = await backfillRepo(client, db, "acme/app", "main");
    expect(count).toEqual({ runs: 1, jobs: 1 });
    expect(await getRunsForRepo(db, "acme/app")).toHaveLength(1);
    expect(await getJobsForRepo(db, "acme/app")).toHaveLength(1);
  });

  it("is idempotent across repeated backfills", async () => {
    const client = new FakeGitHubClient({
      "acme/app": { runs: [run], jobs: { 1: [job] } },
    });
    await backfillRepo(client, db, "acme/app", "main");
    await backfillRepo(client, db, "acme/app", "main");
    expect(await getRunsForRepo(db, "acme/app")).toHaveLength(1);
    expect(await getJobsForRepo(db, "acme/app")).toHaveLength(1);
  });
});
