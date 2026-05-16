// test/detectors/failedRunBurn.test.ts
import { describe, it, expect } from "vitest";
import { failedRunBurn } from "../../src/analyzer/detectors/failedRunBurn";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

function r(id: number, conclusion: string): WorkflowRun {
  return {
    id,
    workflowName: "ci",
    repo: "acme/app",
    headBranch: "feature",
    defaultBranch: "main",
    event: "push",
    conclusion,
    createdAt: "2026-05-01T00:00:00Z",
    updatedAt: "2026-05-01T00:10:00Z",
    runAttempt: 1,
  };
}

function j(runId: number): WorkflowJob {
  return {
    id: runId * 10,
    runId,
    name: "build",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:10:00Z", // 10 min
    conclusion: "failure",
    runAttempt: 1,
  };
}

describe("failedRunBurn", () => {
  it("sums minutes/dollars of failed runs only", () => {
    const runs = [r(1, "failure"), r(2, "success")];
    const f = failedRunBurn(runs, [j(1), j(2)])[0]!;
    expect(f.wastedMinutes).toBe(10);
    expect(f.wastedDollars).toBe(0.08);
    expect(f.evidence.failedRunCount).toBe(1);
  });

  it("returns nothing when no runs failed", () => {
    expect(failedRunBurn([r(1, "success")], [j(1)])).toEqual([]);
  });
});
