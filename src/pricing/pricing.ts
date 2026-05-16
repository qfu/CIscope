import type { WorkflowJob } from "../types";
import { PER_MINUTE_USD } from "./rates";

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// GitHub rounds each job's duration UP to the next whole minute.
export function billableMinutes(job: WorkflowJob): number {
  const start = Date.parse(job.startedAt);
  const end = Date.parse(job.completedAt);
  const seconds = Math.max(0, (end - start) / 1000);
  return Math.ceil(seconds / 60);
}

export function jobCostUsd(job: WorkflowJob): number {
  const mult = job.runnerMultiplier ?? 1;
  const rate = PER_MINUTE_USD[job.os] * mult;
  return round2(billableMinutes(job) * rate);
}

export function jobCostUsdRaw(job: WorkflowJob): number {
  const mult = job.runnerMultiplier ?? 1;
  return billableMinutes(job) * PER_MINUTE_USD[job.os] * mult;
}
