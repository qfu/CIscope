import type { Finding, WorkflowJob, WorkflowRun } from "../../types";
import { billableMinutes, jobCostUsdRaw, round2 } from "../../pricing/pricing";
import { groupBy, sumBy } from "../util";

export function redundantSuperseded(
  runs: WorkflowRun[],
  jobs: WorkflowJob[],
): Finding[] {
  const jobsByRun = groupBy(jobs, (j) => j.runId);
  const branchRuns = groupBy(
    runs.filter((run) => run.headBranch !== run.defaultBranch),
    (run) => `${run.repo}::${run.headBranch}`,
  );

  let wastedMinutes = 0;
  let wastedDollars = 0;
  const supersededRunIds: number[] = [];

  for (const [, group] of branchRuns) {
    if (group.length < 2) continue;
    const sorted = [...group].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
    const superseded = sorted
      .slice(0, -1)
      .filter((run) => run.conclusion !== "cancelled");
    for (const run of superseded) {
      const rj = jobsByRun.get(run.id) ?? [];
      wastedMinutes += sumBy(rj, billableMinutes);
      wastedDollars += sumBy(rj, jobCostUsdRaw);
      supersededRunIds.push(run.id);
    }
  }

  if (supersededRunIds.length === 0) return [];
  return [
    {
      detector: "redundantSuperseded",
      repo: runs[0]?.repo ?? "unknown",
      wastedMinutes,
      wastedDollars: round2(wastedDollars),
      evidence: { supersededRunIds, count: supersededRunIds.length },
      fix: "Add a `concurrency:` block keyed by the git ref with `cancel-in-progress: true` so pushing a new commit cancels in-flight runs for the old one.",
    },
  ];
}
