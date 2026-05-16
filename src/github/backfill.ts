import type { GitHubClient } from "./client";
import type { Database } from "../db/database";
import { normalizeJob, normalizeRun } from "./normalize";
import { upsertJob, upsertRun } from "../db/repositories";
import type { RawRepository } from "./rawTypes";

export async function backfillRepo(
  client: GitHubClient,
  db: Database,
  repoFullName: string,
  defaultBranch: string,
): Promise<{ runs: number; jobs: number }> {
  const repoMeta: RawRepository = {
    full_name: repoFullName,
    private: true,
    default_branch: defaultBranch,
  };
  const rawRuns = await client.listWorkflowRuns(repoFullName);
  let jobCount = 0;
  for (const rawRun of rawRuns) {
    await upsertRun(db, normalizeRun(rawRun, repoMeta));
    const rawJobs = await client.listJobsForRun(repoFullName, rawRun.id);
    for (const rawJob of rawJobs) {
      await upsertJob(db, normalizeJob(rawJob));
      jobCount += 1;
    }
  }
  return { runs: rawRuns.length, jobs: jobCount };
}
