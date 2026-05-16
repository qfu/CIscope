// test/github/octokitClient.contract.test.ts
import { describe, it, expect } from "vitest";
import { OctokitGitHubClient } from "../../src/github/octokitClient";

describe("OctokitGitHubClient job listing", () => {
  it("uses the all-attempts endpoint, not attempt 1 only", () => {
    const src = OctokitGitHubClient.toString();
    expect(src).toContain("listJobsForWorkflowRun");
    expect(src).not.toContain("listJobsForWorkflowRunAttempt");
    expect(src).not.toContain("attempt_number");
  });
});
