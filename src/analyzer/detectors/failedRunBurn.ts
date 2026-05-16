import type { Finding, WorkflowJob, WorkflowRun } from "../../types";
import { billableMinutes, jobCostUsdRaw, round2 } from "../../pricing/pricing";
import { groupBy, sumBy } from "../util";

export function failedRunBurn(
  runs: WorkflowRun[],
  jobs: WorkflowJob[],
): Finding[] {
  const jobsByRun = groupBy(jobs, (j) => j.runId);
  const failed = runs.filter((run) => run.conclusion === "failure");
  if (failed.length === 0) return [];

  let wastedMinutes = 0;
  let wastedDollars = 0;
  for (const run of failed) {
    const rj = jobsByRun.get(run.id) ?? [];
    wastedMinutes += sumBy(rj, billableMinutes);
    wastedDollars += sumBy(rj, jobCostUsdRaw);
  }

  return [
    {
      detector: "failedRunBurn",
      repo: runs[0]?.repo ?? "unknown",
      wastedMinutes,
      wastedDollars: round2(wastedDollars),
      evidence: { failedRunCount: failed.length },
      fix: "Fail fast: run cheap checks (lint, typecheck) before long jobs and use `fail-fast` matrices so red builds stop spending early.",
    },
  ];
}
