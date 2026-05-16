// test/detectors/criticalPathSlow.test.ts
import { describe, it, expect } from "vitest";
import { criticalPathSlow } from "../../src/analyzer/detectors/criticalPathSlow";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

const run: WorkflowRun = {
  id: 1,
  workflowName: "ci",
  repo: "acme/app",
  headBranch: "main",
  defaultBranch: "main",
  event: "push",
  conclusion: "success",
  createdAt: "2026-05-01T00:00:00Z",
  updatedAt: "2026-05-01T00:10:00Z",
  runAttempt: 1,
};

function j(name: string, minutes: number): WorkflowJob {
  return {
    id: Math.random(),
    runId: 1,
    name,
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: new Date(
      Date.parse("2026-05-01T00:00:00Z") + minutes * 60_000,
    ).toISOString(),
    conclusion: "success",
    runAttempt: 1,
  };
}

describe("criticalPathSlow", () => {
  it("ranks top jobs by cost without claiming waste", () => {
    const jobs = [j("e2e", 30), j("e2e", 30), j("unit", 5), j("lint", 1)];
    const f = criticalPathSlow([run], jobs)[0]!;
    expect(f.wastedDollars).toBe(0);
    expect(f.wastedMinutes).toBe(0);
    const top = f.evidence.topJobs as Array<{ name: string }>;
    expect(top[0]!.name).toBe("e2e");
  });

  it("returns nothing with no jobs", () => {
    expect(criticalPathSlow([run], [])).toEqual([]);
  });
});
