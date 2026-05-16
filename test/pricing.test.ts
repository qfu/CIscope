// test/pricing.test.ts
import { describe, it, expect } from "vitest";
import { billableMinutes, jobCostUsd, round2 } from "../src/pricing/pricing";
import type { WorkflowJob } from "../src/types";

function job(p: Partial<WorkflowJob>): WorkflowJob {
  return {
    id: 1,
    runId: 1,
    name: "build",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:05:00Z",
    conclusion: "success",
    runAttempt: 1,
    ...p,
  };
}

describe("pricing", () => {
  it("rounds each job up to the next whole minute", () => {
    expect(
      billableMinutes(job({ completedAt: "2026-05-01T00:04:01Z" })),
    ).toBe(5);
  });

  it("treats a sub-minute job as one billable minute", () => {
    expect(
      billableMinutes(job({ completedAt: "2026-05-01T00:00:30Z" })),
    ).toBe(1);
  });

  it("prices linux at $0.008/min", () => {
    expect(jobCostUsd(job({}))).toBe(0.04); // 5 min * 0.008
  });

  it("applies the runner multiplier", () => {
    expect(jobCostUsd(job({ runnerMultiplier: 4 }))).toBe(0.16);
  });

  it("round2 rounds to cents", () => {
    expect(round2(0.123456)).toBe(0.12);
  });
});
