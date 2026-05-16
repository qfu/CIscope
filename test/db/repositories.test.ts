// test/db/repositories.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import type { Database } from "../../src/db/database";
import {
  upsertAccount,
  upsertRepo,
  upsertRun,
  upsertJob,
  getRunsForRepo,
  getJobsForRepo,
  saveFindings,
  getFindings,
} from "../../src/db/repositories";
import type { WorkflowJob, WorkflowRun, Finding } from "../../src/types";

const run: WorkflowRun = {
  id: 1,
  workflowName: "ci",
  repo: "acme/app",
  headBranch: "feature",
  defaultBranch: "main",
  event: "push",
  conclusion: "success",
  createdAt: "2026-05-01T00:00:00.000Z",
  updatedAt: "2026-05-01T00:10:00.000Z",
  runAttempt: 1,
};

const job: WorkflowJob = {
  id: 11,
  runId: 1,
  name: "build",
  os: "linux",
  startedAt: "2026-05-01T00:00:00.000Z",
  completedAt: "2026-05-01T00:05:00.000Z",
  conclusion: "success",
  runAttempt: 1,
};

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
});

describe("repositories", () => {
  it("upserts and reads back a run (idempotent)", async () => {
    await upsertRun(db, run);
    await upsertRun(db, { ...run, conclusion: "failure" }); // same id, updated
    const runs = await getRunsForRepo(db, "acme/app");
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual({ ...run, conclusion: "failure" });
  });

  it("upserts and reads back jobs scoped by repo via run join", async () => {
    await upsertRun(db, run);
    await upsertJob(db, job);
    await upsertJob(db, job); // idempotent
    const jobs = await getJobsForRepo(db, "acme/app");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toEqual(job);
  });

  it("does not return jobs from other repos", async () => {
    await upsertRun(db, run);
    await upsertRun(db, { ...run, id: 2, repo: "other/repo" });
    await upsertJob(db, job);
    await upsertJob(db, { ...job, id: 22, runId: 2 });
    const jobs = await getJobsForRepo(db, "acme/app");
    expect(jobs.map((j) => j.id)).toEqual([11]);
  });

  it("upserts account and repo without error", async () => {
    await upsertAccount(db, { installationId: 9, owner: "acme" });
    await upsertRepo(db, {
      fullName: "acme/app",
      installationId: 9,
      isPrivate: true,
      defaultBranch: "main",
    });
    const res = await db.query("select count(*)::int as n from repos");
    expect(res.rows[0].n).toBe(1);
  });

  it("replaces findings for a repo on save", async () => {
    const f: Finding = {
      detector: "flakyRetryBurn",
      repo: "acme/app",
      wastedMinutes: 10,
      wastedDollars: 0.08,
      evidence: { count: 1 },
      fix: "fix it",
    };
    await saveFindings(db, "acme/app", [f]);
    await saveFindings(db, "acme/app", [{ ...f, wastedDollars: 0.16 }]);
    const got = await getFindings(db, "acme/app");
    expect(got).toHaveLength(1);
    expect(got[0]!.wastedDollars).toBe(0.16);
    expect(got[0]!.evidence).toEqual({ count: 1 });
  });
});
