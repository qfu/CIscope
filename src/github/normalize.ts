import type { RunnerOS, WorkflowJob, WorkflowRun } from "../types";
import type {
  InstallationEvent,
  RawRepository,
  RawWorkflowJob,
  RawWorkflowRun,
} from "./rawTypes";

export interface AccountRow {
  installationId: number;
  owner: string;
}

export interface RepoRow {
  fullName: string;
  installationId: number;
  isPrivate: boolean;
  defaultBranch: string;
}

export function osFromLabels(labels: string[]): RunnerOS {
  for (const label of labels) {
    const l = label.toLowerCase();
    if (l.includes("windows")) return "windows";
    if (l.includes("macos") || l.includes("mac-")) return "macos";
    if (l.includes("ubuntu") || l.includes("linux")) return "linux";
  }
  return "linux";
}

export function normalizeRun(
  raw: RawWorkflowRun,
  repo: RawRepository,
): WorkflowRun {
  return {
    id: raw.id,
    workflowName: raw.name,
    repo: repo.full_name,
    headBranch: raw.head_branch,
    defaultBranch: repo.default_branch,
    event: raw.event,
    conclusion: raw.conclusion ?? "",
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    runAttempt: raw.run_attempt,
  };
}

export function normalizeJob(raw: RawWorkflowJob): WorkflowJob {
  return {
    id: raw.id,
    runId: raw.run_id,
    name: raw.name,
    os: osFromLabels(raw.labels),
    startedAt: raw.started_at,
    completedAt: raw.completed_at ?? raw.started_at,
    conclusion: raw.conclusion ?? "",
    runAttempt: raw.run_attempt,
  };
}

export function normalizeInstallation(ev: InstallationEvent): {
  account: AccountRow;
  repos: RepoRow[];
} {
  const installationId = ev.installation.id;
  return {
    account: { installationId, owner: ev.installation.account.login },
    repos: (ev.repositories ?? []).map((r) => ({
      fullName: r.full_name,
      installationId,
      isPrivate: r.private,
      defaultBranch: r.default_branch,
    })),
  };
}
