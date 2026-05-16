import type { Finding, WorkflowJob, WorkflowRun } from "../../types";
import { billableMinutes, jobCostUsdRaw, round2 } from "../../pricing/pricing";
import { groupBy } from "../util";

export function flakyRetryBurn(
  runs: WorkflowRun[],
  jobs: WorkflowJob[],
): Finding[] {
  const byRunName = groupBy(jobs, (j) => `${j.runId}::${j.name}`);
  let wastedMinutes = 0;
  let wastedDollars = 0;
  const flakyKeys: string[] = [];

  for (const [key, group] of byRunName) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => a.runAttempt - b.runAttempt);
    const last = sorted.at(-1);
    if (!last) continue;
    if (last.conclusion !== "success") continue;
    const failedEarlier = sorted
      .slice(0, -1)
      .filter((g) => g.conclusion === "failure");
    if (failedEarlier.length === 0) continue;
    for (const fj of failedEarlier) {
      wastedMinutes += billableMinutes(fj);
      wastedDollars += jobCostUsdRaw(fj);
    }
    flakyKeys.push(key);
  }

  if (flakyKeys.length === 0) return [];
  return [
    {
      detector: "flakyRetryBurn",
      repo: runs[0]?.repo ?? "unknown",
      wastedMinutes,
      wastedDollars: round2(wastedDollars),
      evidence: { flakyJobKeys: flakyKeys, count: flakyKeys.length },
      fix: "Stabilize these flaky jobs. Failed attempts that later pass on retry are pure wasted spend; quarantine or fix the underlying nondeterminism.",
    },
  ];
}
