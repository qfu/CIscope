// test/detectors/flakyRetryBurn.test.ts
import { describe, it, expect } from "vitest";
import { flakyRetryBurn } from "../../src/analyzer/detectors/flakyRetryBurn";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

const run: WorkflowRun = {
  id: 1,
  workflowName: "ci",
  repo: "acme/app",
  headBranch: "feature",
  defaultBranch: "main",
  event: "push",
  conclusion: "success",
  createdAt: "2026-05-01T00:00:00Z",
  updatedAt: "2026-05-01T00:10:00Z",
  runAttempt: 2,
};

function j(p: Partial<WorkflowJob>): WorkflowJob {
  return {
    id: Math.random(),
    runId: 1,
    name: "test",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:10:00Z", // 10 billable min
    conclusion: "failure",
    runAttempt: 1,
    ...p,
  };
}

describe("flakyRetryBurn", () => {
  it("counts failed earlier attempts that later passed as waste", () => {
    const jobs = [
      j({ runAttempt: 1, conclusion: "failure" }),
      j({ runAttempt: 2, conclusion: "success" }),
    ];
    const f = flakyRetryBurn([run], jobs)[0]!;
    expect(f.detector).toBe("flakyRetryBurn");
    expect(f.wastedMinutes).toBe(10);
    expect(f.wastedDollars).toBe(0.08); // 10 min * 0.008
    expect(f.repo).toBe("acme/app");
  });

  it("returns nothing when the last attempt also failed", () => {
    const jobs = [
      j({ runAttempt: 1, conclusion: "failure" }),
      j({ runAttempt: 2, conclusion: "failure" }),
    ];
    expect(flakyRetryBurn([run], jobs)).toEqual([]);
  });

  it("returns nothing when there are no retries", () => {
    expect(
      flakyRetryBurn([run], [j({ runAttempt: 1, conclusion: "success" })]),
    ).toEqual([]);
  });
});
