// test/analyze.test.ts
import { describe, it, expect } from "vitest";
import { analyze } from "../src/analyzer/index";
import type { WorkflowJob, WorkflowRun } from "../src/types";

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
    completedAt: "2026-05-01T00:10:00Z",
    conclusion: "failure",
    runAttempt: 1,
    ...p,
  };
}

describe("analyze", () => {
  it("runs all detectors and sorts findings by wastedDollars desc", () => {
    const jobs = [
      j({ runAttempt: 1, conclusion: "failure" }),
      j({ runAttempt: 2, conclusion: "success" }),
    ];
    const findings = analyze([run], jobs);
    const detectors = findings.map((f) => f.detector);
    expect(detectors).toContain("flakyRetryBurn");
    expect(detectors).toContain("criticalPathSlow");
    for (let i = 1; i < findings.length; i++) {
      expect(findings[i - 1]!.wastedDollars).toBeGreaterThanOrEqual(
        findings[i]!.wastedDollars,
      );
    }
  });

  it("returns an empty array when there is no data", () => {
    expect(analyze([], [])).toEqual([]);
  });
});
