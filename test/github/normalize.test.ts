// test/github/normalize.test.ts
import { describe, it, expect } from "vitest";
import {
  osFromLabels,
  normalizeRun,
  normalizeJob,
  normalizeInstallation,
} from "../../src/github/normalize";
import type {
  RawRepository,
  RawWorkflowRun,
  RawWorkflowJob,
  InstallationEvent,
} from "../../src/github/rawTypes";

const repo: RawRepository = {
  full_name: "acme/app",
  private: true,
  default_branch: "main",
};

describe("osFromLabels", () => {
  it("maps ubuntu to linux", () => {
    expect(osFromLabels(["ubuntu-latest"])).toBe("linux");
  });
  it("maps windows", () => {
    expect(osFromLabels(["windows-2022"])).toBe("windows");
  });
  it("maps macos", () => {
    expect(osFromLabels(["macos-14"])).toBe("macos");
  });
  it("defaults unknown labels to linux (cheapest, never overclaims)", () => {
    expect(osFromLabels(["self-hosted", "gpu"])).toBe("linux");
  });
});

describe("normalizeRun", () => {
  it("maps a raw run to a WorkflowRun", () => {
    const raw: RawWorkflowRun = {
      id: 7,
      name: "CI",
      head_branch: "feature",
      event: "push",
      status: "completed",
      conclusion: "success",
      created_at: "2026-05-01T00:00:00Z",
      updated_at: "2026-05-01T00:10:00Z",
      run_attempt: 2,
    };
    expect(normalizeRun(raw, repo)).toEqual({
      id: 7,
      workflowName: "CI",
      repo: "acme/app",
      headBranch: "feature",
      defaultBranch: "main",
      event: "push",
      conclusion: "success",
      createdAt: "2026-05-01T00:00:00Z",
      updatedAt: "2026-05-01T00:10:00Z",
      runAttempt: 2,
    });
  });

  it("normalizes a null conclusion to empty string", () => {
    const raw: RawWorkflowRun = {
      id: 8,
      name: "CI",
      head_branch: "main",
      event: "push",
      status: "in_progress",
      conclusion: null,
      created_at: "2026-05-01T00:00:00Z",
      updated_at: "2026-05-01T00:01:00Z",
      run_attempt: 1,
    };
    expect(normalizeRun(raw, repo).conclusion).toBe("");
  });
});

describe("normalizeJob", () => {
  it("maps a raw job to a WorkflowJob with OS from labels", () => {
    const raw: RawWorkflowJob = {
      id: 11,
      run_id: 7,
      name: "build",
      status: "completed",
      conclusion: "failure",
      started_at: "2026-05-01T00:00:00Z",
      completed_at: "2026-05-01T00:05:00Z",
      labels: ["windows-latest"],
      run_attempt: 1,
    };
    expect(normalizeJob(raw)).toEqual({
      id: 11,
      runId: 7,
      name: "build",
      os: "windows",
      startedAt: "2026-05-01T00:00:00Z",
      completedAt: "2026-05-01T00:05:00Z",
      conclusion: "failure",
      runAttempt: 1,
    });
  });

  it("uses started_at as completed_at when completed_at is null (zero billable)", () => {
    const raw: RawWorkflowJob = {
      id: 12,
      run_id: 7,
      name: "build",
      status: "in_progress",
      conclusion: null,
      started_at: "2026-05-01T00:00:00Z",
      completed_at: null,
      labels: ["ubuntu-latest"],
      run_attempt: 1,
    };
    const j = normalizeJob(raw);
    expect(j.completedAt).toBe("2026-05-01T00:00:00Z");
    expect(j.conclusion).toBe("");
  });
});

describe("normalizeInstallation", () => {
  it("extracts an account and its repos", () => {
    const ev: InstallationEvent = {
      action: "created",
      installation: { id: 99, account: { login: "acme" } },
      repositories: [repo],
    };
    expect(normalizeInstallation(ev)).toEqual({
      account: { installationId: 99, owner: "acme" },
      repos: [
        { fullName: "acme/app", installationId: 99, isPrivate: true, defaultBranch: "main" },
      ],
    });
  });

  it("handles an installation with no repositories", () => {
    const ev: InstallationEvent = {
      action: "created",
      installation: { id: 5, account: { login: "solo" } },
    };
    expect(normalizeInstallation(ev)).toEqual({
      account: { installationId: 5, owner: "solo" },
      repos: [],
    });
  });
});
