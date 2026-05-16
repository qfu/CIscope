// test/adapters.smoke.test.ts
import { describe, it, expect } from "vitest";
import { newPgDatabase } from "../src/db/pg";
import { OctokitGitHubClient } from "../src/github/octokitClient";

describe("production adapters shape", () => {
  it("newPgDatabase returns a Database-shaped object", () => {
    const db = newPgDatabase("postgres://user:pass@localhost:5432/db");
    expect(typeof db.query).toBe("function");
    expect(typeof db.exec).toBe("function");
  });

  it("OctokitGitHubClient implements the GitHubClient methods", () => {
    const c = new OctokitGitHubClient("fake-token");
    expect(typeof c.listWorkflowRuns).toBe("function");
    expect(typeof c.listJobsForRun).toBe("function");
  });
});
