export type RunnerOS = "linux" | "windows" | "macos";

export interface WorkflowJob {
  id: number;
  runId: number;
  name: string;
  os: RunnerOS;
  startedAt: string; // ISO 8601
  completedAt: string; // ISO 8601
  conclusion: string; // "success" | "failure" | "cancelled" | "skipped" | ...
  runAttempt: number;
  runnerMultiplier?: number; // larger runners cost more; default 1
}

export interface WorkflowRun {
  id: number;
  workflowName: string;
  repo: string; // "owner/name"
  headBranch: string;
  defaultBranch: string;
  event: string; // "push" | "pull_request" | ...
  conclusion: string; // "success" | "failure" | "cancelled" | ...
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  runAttempt: number;
}

export interface Finding {
  detector: string;
  repo: string;
  wastedMinutes: number;
  wastedDollars: number;
  evidence: Record<string, unknown>;
  fix: string;
}
