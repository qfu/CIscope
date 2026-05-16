// test/github/client.test.ts
import { describe, it, expect } from "vitest";
import { FakeGitHubClient } from "../../src/github/client";
import type { RawWorkflowRun, RawWorkflowJob } from "../../src/github/rawTypes";

const run: RawWorkflowRun = {
  id: 1,
  name: "ci",
  head_branch: "main",
  event: "push",
  status: "completed",
  conclusion: "success",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:05:00Z",
  run_attempt: 1,
};
const job: RawWorkflowJob = {
  id: 11,
  run_id: 1,
  name: "build",
  status: "completed",
  conclusion: "success",
  started_at: "2026-05-01T00:00:00Z",
  completed_at: "2026-05-01T00:05:00Z",
  labels: ["ubuntu-latest"],
  run_attempt: 1,
};

describe("FakeGitHubClient", () => {
  it("returns seeded runs for a repo", async () => {
    const c = new FakeGitHubClient({ "acme/app": { runs: [run], jobs: { 1: [job] } } });
    expect(await c.listWorkflowRuns("acme/app")).toEqual([run]);
    expect(await c.listJobsForRun("acme/app", 1)).toEqual([job]);
  });

  it("returns empty arrays for unknown repo/run", async () => {
    const c = new FakeGitHubClient({});
    expect(await c.listWorkflowRuns("nope/none")).toEqual([]);
    expect(await c.listJobsForRun("nope/none", 999)).toEqual([]);
  });
});
