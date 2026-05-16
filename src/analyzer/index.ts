import type { Finding, WorkflowJob, WorkflowRun } from "../types";
import { flakyRetryBurn } from "./detectors/flakyRetryBurn";
import { redundantSuperseded } from "./detectors/redundantSuperseded";
import { failedRunBurn } from "./detectors/failedRunBurn";
import { criticalPathSlow } from "./detectors/criticalPathSlow";

type Detector = (runs: WorkflowRun[], jobs: WorkflowJob[]) => Finding[];

const DETECTORS: Detector[] = [
  flakyRetryBurn,
  redundantSuperseded,
  failedRunBurn,
  criticalPathSlow,
];

export function analyze(
  runs: WorkflowRun[],
  jobs: WorkflowJob[],
): Finding[] {
  return DETECTORS.flatMap((d) => d(runs, jobs)).sort(
    (a, b) => b.wastedDollars - a.wastedDollars,
  );
}
