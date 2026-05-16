import { readFileSync } from "node:fs";
import { analyze } from "./analyzer/index";
import type { WorkflowJob, WorkflowRun } from "./types";

function main(): void {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: ciscope <runs-and-jobs.json>");
    process.exit(1);
  }
  const data = JSON.parse(readFileSync(path, "utf8")) as {
    runs: WorkflowRun[];
    jobs: WorkflowJob[];
  };
  const findings = analyze(data.runs, data.jobs);
  for (const f of findings) {
    console.log(
      `[${f.detector}] $${f.wastedDollars} / ${f.wastedMinutes} min — ${f.fix}`,
    );
  }
}

main();
