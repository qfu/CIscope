import type { RawWorkflowJob, RawWorkflowRun } from "./rawTypes";

export interface GitHubClient {
  listWorkflowRuns(repo: string): Promise<RawWorkflowRun[]>;
  listJobsForRun(repo: string, runId: number): Promise<RawWorkflowJob[]>;
}

export interface FakeRepoData {
  runs: RawWorkflowRun[];
  jobs: Record<number, RawWorkflowJob[]>;
}

export class FakeGitHubClient implements GitHubClient {
  constructor(private readonly data: Record<string, FakeRepoData>) {}

  async listWorkflowRuns(repo: string): Promise<RawWorkflowRun[]> {
    return this.data[repo]?.runs ?? [];
  }

  async listJobsForRun(
    repo: string,
    runId: number,
  ): Promise<RawWorkflowJob[]> {
    return this.data[repo]?.jobs[runId] ?? [];
  }
}
