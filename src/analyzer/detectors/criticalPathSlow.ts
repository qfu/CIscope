import type { Finding, WorkflowJob, WorkflowRun } from "../../types";
import { billableMinutes, jobCostUsd, round2 } from "../../pricing/pricing";
import { groupBy, sumBy } from "../util";

export function criticalPathSlow(
  runs: WorkflowRun[],
  jobs: WorkflowJob[],
): Finding[] {
  if (jobs.length === 0) return [];
  const byName = groupBy(jobs, (j) => j.name);
  const ranked = [...byName.entries()]
    .map(([name, js]) => ({
      name,
      minutes: sumBy(js, billableMinutes),
      dollars: round2(sumBy(js, jobCostUsd)),
    }))
    .sort((a, b) => b.dollars - a.dollars)
    .slice(0, 3);

  return [
    {
      detector: "criticalPathSlow",
      repo: runs[0]?.repo ?? "unknown",
      wastedMinutes: 0,
      wastedDollars: 0,
      evidence: { topJobs: ranked },
      fix: "These jobs dominate CI spend. Optimize the most expensive first: parallelize, add caching, or right-size the runner.",
    },
  ];
}
