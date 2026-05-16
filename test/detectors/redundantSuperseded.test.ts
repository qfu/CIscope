// test/detectors/redundantSuperseded.test.ts
import { describe, it, expect } from "vitest";
import { redundantSuperseded } from "../../src/analyzer/detectors/redundantSuperseded";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

function r(p: Partial<WorkflowRun>): WorkflowRun {
  return {
    id: 1,
    workflowName: "ci",
    repo: "acme/app",
    headBranch: "feature",
    defaultBranch: "main",
    event: "push",
    conclusion: "success",
    createdAt: "2026-05-01T00:00:00Z",
    updatedAt: "2026-05-01T00:10:00Z",
    runAttempt: 1,
    ...p,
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
    conclusion: "success",
    runAttempt: 1,
  };
}

describe("redundantSuperseded", () => {
  it("flags older non-cancelled runs on the same branch as waste", () => {
    const runs = [
      r({ id: 1, createdAt: "2026-05-01T00:00:00Z" }),
      r({ id: 2, createdAt: "2026-05-01T00:05:00Z" }),
    ];
    const f = redundantSuperseded(runs, [j(1), j(2)])[0]!;
    expect(f.wastedMinutes).toBe(10); // run 1 superseded by run 2
    expect(f.wastedDollars).toBe(0.08);
    expect(f.evidence.supersededRunIds).toEqual([1]);
  });

  it("ignores runs that were already cancelled", () => {
    const runs = [
      r({ id: 1, createdAt: "2026-05-01T00:00:00Z", conclusion: "cancelled" }),
      r({ id: 2, createdAt: "2026-05-01T00:05:00Z" }),
    ];
    expect(redundantSuperseded(runs, [j(1), j(2)])).toEqual([]);
  });

  it("ignores default-branch runs", () => {
    const runs = [
      r({ id: 1, headBranch: "main", createdAt: "2026-05-01T00:00:00Z" }),
      r({ id: 2, headBranch: "main", createdAt: "2026-05-01T00:05:00Z" }),
    ];
    expect(redundantSuperseded(runs, [j(1), j(2)])).toEqual([]);
  });
});
