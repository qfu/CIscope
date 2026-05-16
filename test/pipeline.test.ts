// test/pipeline.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { createHmac } from "node:crypto";
import { newPgliteDatabase } from "../src/db/pglite";
import { migrate } from "../src/db/schema";
import { ingestWebhook, analyzeRepo } from "../src/pipeline";
import { getRunsForRepo, getJobsForRepo, getFindings } from "../src/db/repositories";
import type { Database } from "../src/db/database";

const SECRET = "whsec";
function sign(body: string): string {
  return "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");
}

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
});

const repo = { full_name: "acme/app", private: true, default_branch: "main" };

describe("ingestWebhook", () => {
  it("rejects an invalid signature", async () => {
    const body = JSON.stringify({ action: "completed" });
    const res = await ingestWebhook(
      db, "workflow_run", body, "sha256=bad", SECRET,
    );
    expect(res.ok).toBe(false);
  });

  it("ingests a workflow_run then a workflow_job", async () => {
    const runBody = JSON.stringify({
      action: "completed",
      workflow_run: {
        id: 1, name: "ci", head_branch: "feature", event: "push",
        status: "completed", conclusion: "success",
        created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:18:00Z",
        run_attempt: 1,
      },
      repository: repo,
    });
    expect((await ingestWebhook(db, "workflow_run", runBody, sign(runBody), SECRET)).ok).toBe(true);

    const jobBody = JSON.stringify({
      action: "completed",
      workflow_job: {
        id: 11, run_id: 1, name: "build", status: "completed",
        conclusion: "failure", started_at: "2026-05-01T00:00:00Z",
        completed_at: "2026-05-01T00:18:00Z", labels: ["ubuntu-latest"],
        run_attempt: 1,
      },
      repository: repo,
    });
    expect((await ingestWebhook(db, "workflow_job", jobBody, sign(jobBody), SECRET)).ok).toBe(true);

    expect(await getRunsForRepo(db, "acme/app")).toHaveLength(1);
    expect(await getJobsForRepo(db, "acme/app")).toHaveLength(1);
  });

  it("rejects a signed but non-JSON body without throwing", async () => {
    const body = "not-json{";
    const res = await ingestWebhook(db, "workflow_run", body, sign(body), SECRET);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("invalid json");
  });

  it("ingests an installation event creating account and repos", async () => {
    const body = JSON.stringify({
      action: "created",
      installation: { id: 42, account: { login: "acme" } },
      repositories: [repo],
    });
    const res = await ingestWebhook(db, "installation", body, sign(body), SECRET);
    expect(res.ok).toBe(true);
    const n = await db.query("select count(*)::int as n from repos");
    expect(n.rows[0].n).toBe(1);
  });
});

describe("analyzeRepo", () => {
  it("analyzes stored data and persists findings", async () => {
    // run with a flaky retry: attempt 1 failed (18 min), attempt 2 succeeded
    const runBody = JSON.stringify({
      action: "completed",
      workflow_run: {
        id: 1, name: "ci", head_branch: "feature", event: "push",
        status: "completed", conclusion: "success",
        created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:33:00Z",
        run_attempt: 2,
      },
      repository: repo,
    });
    await ingestWebhook(db, "workflow_run", runBody, sign(runBody), SECRET);
    for (const j of [
      { id: 11, attempt: 1, concl: "failure", end: "2026-05-01T00:18:00Z" },
      { id: 12, attempt: 2, concl: "success", end: "2026-05-01T00:33:00Z" },
    ]) {
      const jb = JSON.stringify({
        action: "completed",
        workflow_job: {
          id: j.id, run_id: 1, name: "e2e", status: "completed",
          conclusion: j.concl, started_at: "2026-05-01T00:00:00Z",
          completed_at: j.end, labels: ["ubuntu-latest"], run_attempt: j.attempt,
        },
        repository: repo,
      });
      await ingestWebhook(db, "workflow_job", jb, sign(jb), SECRET);
    }
    const findings = await analyzeRepo(db, "acme/app");
    const flaky = findings.find((f) => f.detector === "flakyRetryBurn");
    expect(flaky).toBeDefined();
    expect(flaky!.wastedMinutes).toBe(18);
    expect(flaky!.wastedDollars).toBe(0.14);

    const stored = await getFindings(db, "acme/app");
    expect(stored.find((f) => f.detector === "flakyRetryBurn")).toBeDefined();
  });
});
