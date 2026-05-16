import { Octokit } from "@octokit/rest";
import type { GitHubClient } from "./client";
import type { RawWorkflowJob, RawWorkflowRun } from "./rawTypes";

export class OctokitGitHubClient implements GitHubClient {
  private readonly octokit: Octokit;

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
  }

  async listWorkflowRuns(repo: string): Promise<RawWorkflowRun[]> {
    const [owner, name] = repo.split("/");
    const res = await this.octokit.paginate(
      this.octokit.actions.listWorkflowRunsForRepo,
      { owner: owner!, repo: name!, per_page: 100 },
    );
    return res as unknown as RawWorkflowRun[];
  }

  async listJobsForRun(
    repo: string,
    runId: number,
  ): Promise<RawWorkflowJob[]> {
    const [owner, name] = repo.split("/");
    const res = await this.octokit.paginate(
      this.octokit.actions.listJobsForWorkflowRunAttempt,
      { owner: owner!, repo: name!, run_id: runId, attempt_number: 1, per_page: 100 },
    );
    return res as unknown as RawWorkflowJob[];
  }
}
