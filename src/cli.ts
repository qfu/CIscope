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
  let total = 0;
  for (const f of findings) {
    total += f.wastedDollars;
    console.log(
      `[${f.detector}] $${f.wastedDollars} / ${f.wastedMinutes} min — ${f.fix}`,
    );
  }
  console.log(`\nTotal quantified waste: $${Math.round(total * 100) / 100}`);
}

main();
