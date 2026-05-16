# CIscope Analyzer Core — Implementation Plan (Plan 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a pure, dependency-free TypeScript library + CLI that takes normalized GitHub Actions run/job data and emits dollar-quantified, conservatively-estimated waste findings with copy-pasteable fixes.

**Architecture:** No I/O, no framework, no DB. Pure functions only: a pricing module (minutes → USD using GitHub's published rates) and an analyzer composed of independent detector functions, each `(runs, jobs) => Finding[]`. A thin CLI reads a JSON fixture and prints findings. This is the credibility-critical core from the spec, built and tested in isolation before any infrastructure exists.

**Tech Stack:** TypeScript, Node ≥ 20, Vitest (TS-native test runner), tsx (run TS without a build).

**Scope note:** This plan is Plan 1 of 3. It ships four detectors reliably derivable from run/job summary data: `flakyRetryBurn`, `redundantSuperseded`, `failedRunBurn`, `criticalPathSlow`. The spec's `cacheMiss` and `oversizedMatrix` detectors require step-level/matrix data not present in run/job summaries; they are deferred to Plan 2 (ingestion) where that data becomes available. Estimates are deliberately conservative per the spec's "under-claim, never overclaim" risk mitigation.

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.gitignore`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "ciscope-analyzer",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": { "ciscope": "./src/cli.ts" },
  "scripts": {
    "test": "vitest run",
    "cli": "tsx src/cli.ts"
  },
  "devDependencies": {
    "typescript": "^5.5.4",
    "vitest": "^2.0.5",
    "tsx": "^4.16.2",
    "@types/node": "^20.14.0"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["src", "test"]
}
```

- [ ] **Step 3: Create `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/**/*.test.ts"] },
});
```

- [ ] **Step 4: Create `.gitignore`**

```
node_modules
dist
*.log
```

- [ ] **Step 5: Install dependencies**

Run: `npm install`
Expected: dependencies install, `node_modules/` created, no errors.

- [ ] **Step 6: Verify the test runner works with no tests**

Run: `npm test`
Expected: Vitest reports "No test files found" (exit non-zero is acceptable here; this only confirms the toolchain runs).

- [ ] **Step 7: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore package-lock.json
git commit -m "chore: scaffold analyzer core project"
```

---

### Task 2: Core types

**Files:**
- Create: `src/types.ts`

- [ ] **Step 1: Create `src/types.ts`**

```ts
export type RunnerOS = "linux" | "windows" | "macos";

export interface WorkflowJob {
  id: number;
  runId: number;
  name: string;
  os: RunnerOS;
  startedAt: string; // ISO 8601
  completedAt: string; // ISO 8601
  conclusion: string; // "success" | "failure" | "cancelled" | "skipped" | ...
  runAttempt: number;
  runnerMultiplier?: number; // larger runners cost more; default 1
}

export interface WorkflowRun {
  id: number;
  workflowName: string;
  repo: string; // "owner/name"
  headBranch: string;
  defaultBranch: string;
  event: string; // "push" | "pull_request" | ...
  conclusion: string; // "success" | "failure" | "cancelled" | ...
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  runAttempt: number;
}

export interface Finding {
  detector: string;
  repo: string;
  wastedMinutes: number;
  wastedDollars: number;
  evidence: Record<string, unknown>;
  fix: string;
}
```

- [ ] **Step 2: Typecheck the file compiles**

Run: `npx tsc --noEmit`
Expected: no output, exit 0.

- [ ] **Step 3: Commit**

```bash
git add src/types.ts
git commit -m "feat: add core analyzer types"
```

---

### Task 3: Pricing module

**Files:**
- Create: `src/pricing/rates.ts`
- Create: `src/pricing/pricing.ts`
- Test: `test/pricing.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/pricing.test.ts
import { describe, it, expect } from "vitest";
import { billableMinutes, jobCostUsd, round2 } from "../src/pricing/pricing";
import type { WorkflowJob } from "../src/types";

function job(p: Partial<WorkflowJob>): WorkflowJob {
  return {
    id: 1,
    runId: 1,
    name: "build",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:05:00Z",
    conclusion: "success",
    runAttempt: 1,
    ...p,
  };
}

describe("pricing", () => {
  it("rounds each job up to the next whole minute", () => {
    expect(
      billableMinutes(job({ completedAt: "2026-05-01T00:04:01Z" })),
    ).toBe(5);
  });

  it("treats a sub-minute job as one billable minute", () => {
    expect(
      billableMinutes(job({ completedAt: "2026-05-01T00:00:30Z" })),
    ).toBe(1);
  });

  it("prices linux at $0.008/min", () => {
    expect(jobCostUsd(job({}))).toBe(0.04); // 5 min * 0.008
  });

  it("applies the runner multiplier", () => {
    expect(jobCostUsd(job({ runnerMultiplier: 4 }))).toBe(0.16);
  });

  it("round2 rounds to cents", () => {
    expect(round2(0.123456)).toBe(0.12);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/pricing.test.ts`
Expected: FAIL — cannot resolve `../src/pricing/pricing`.

- [ ] **Step 3: Create `src/pricing/rates.ts`**

```ts
import type { RunnerOS } from "../types";

// GitHub Actions standard per-minute USD rates for private repos (2026).
export const PER_MINUTE_USD: Record<RunnerOS, number> = {
  linux: 0.008,
  windows: 0.016,
  macos: 0.08,
};
```

- [ ] **Step 4: Create `src/pricing/pricing.ts`**

```ts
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
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run test/pricing.test.ts`
Expected: PASS — 5 tests green.

- [ ] **Step 6: Commit**

```bash
git add src/pricing/rates.ts src/pricing/pricing.ts test/pricing.test.ts
git commit -m "feat: add pricing module with conservative billable-minute rounding"
```

---

### Task 4: Grouping/sum utilities

**Files:**
- Create: `src/analyzer/util.ts`
- Test: `test/util.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/util.test.ts
import { describe, it, expect } from "vitest";
import { groupBy, sumBy } from "../src/analyzer/util";

describe("util", () => {
  it("groups items by key", () => {
    const g = groupBy([1, 2, 3, 4], (n) => (n % 2 === 0 ? "even" : "odd"));
    expect(g.get("even")).toEqual([2, 4]);
    expect(g.get("odd")).toEqual([1, 3]);
  });

  it("sums by accessor", () => {
    expect(sumBy([{ v: 2 }, { v: 3 }], (x) => x.v)).toBe(5);
  });

  it("sums empty array to zero", () => {
    expect(sumBy([] as { v: number }[], (x) => x.v)).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/util.test.ts`
Expected: FAIL — cannot resolve `../src/analyzer/util`.

- [ ] **Step 3: Create `src/analyzer/util.ts`**

```ts
export function groupBy<T, K extends string | number>(
  items: T[],
  key: (item: T) => K,
): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const it of items) {
    const k = key(it);
    const arr = m.get(k);
    if (arr) arr.push(it);
    else m.set(k, [it]);
  }
  return m;
}

export function sumBy<T>(items: T[], val: (item: T) => number): number {
  return items.reduce((acc, it) => acc + val(it), 0);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/util.test.ts`
Expected: PASS — 3 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/analyzer/util.ts test/util.test.ts
git commit -m "feat: add grouping and sum utilities"
```

---

### Task 5: Detector — flakyRetryBurn

**Files:**
- Create: `src/analyzer/detectors/flakyRetryBurn.ts`
- Test: `test/detectors/flakyRetryBurn.test.ts`

Definition: within one run, group jobs by name. If the highest-attempt job for that name succeeded but an earlier attempt of the same name failed, the failed earlier attempts are wasted spend.

- [ ] **Step 1: Write the failing test**

```ts
// test/detectors/flakyRetryBurn.test.ts
import { describe, it, expect } from "vitest";
import { flakyRetryBurn } from "../../src/analyzer/detectors/flakyRetryBurn";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

const run: WorkflowRun = {
  id: 1,
  workflowName: "ci",
  repo: "acme/app",
  headBranch: "feature",
  defaultBranch: "main",
  event: "push",
  conclusion: "success",
  createdAt: "2026-05-01T00:00:00Z",
  updatedAt: "2026-05-01T00:10:00Z",
  runAttempt: 2,
};

function j(p: Partial<WorkflowJob>): WorkflowJob {
  return {
    id: Math.random(),
    runId: 1,
    name: "test",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:10:00Z", // 10 billable min
    conclusion: "failure",
    runAttempt: 1,
    ...p,
  };
}

describe("flakyRetryBurn", () => {
  it("counts failed earlier attempts that later passed as waste", () => {
    const jobs = [
      j({ runAttempt: 1, conclusion: "failure" }),
      j({ runAttempt: 2, conclusion: "success" }),
    ];
    const [f] = flakyRetryBurn([run], jobs);
    expect(f.detector).toBe("flakyRetryBurn");
    expect(f.wastedMinutes).toBe(10);
    expect(f.wastedDollars).toBe(0.08); // 10 min * 0.008
    expect(f.repo).toBe("acme/app");
  });

  it("returns nothing when the last attempt also failed", () => {
    const jobs = [
      j({ runAttempt: 1, conclusion: "failure" }),
      j({ runAttempt: 2, conclusion: "failure" }),
    ];
    expect(flakyRetryBurn([run], jobs)).toEqual([]);
  });

  it("returns nothing when there are no retries", () => {
    expect(
      flakyRetryBurn([run], [j({ runAttempt: 1, conclusion: "success" })]),
    ).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/detectors/flakyRetryBurn.test.ts`
Expected: FAIL — cannot resolve detector module.

- [ ] **Step 3: Create `src/analyzer/detectors/flakyRetryBurn.ts`**

```ts
import type { Finding, WorkflowJob, WorkflowRun } from "../../types";
import { billableMinutes, jobCostUsd, round2 } from "../../pricing/pricing";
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
    const last = sorted[sorted.length - 1];
    if (last.conclusion !== "success") continue;
    const failedEarlier = sorted
      .slice(0, -1)
      .filter((g) => g.conclusion === "failure");
    if (failedEarlier.length === 0) continue;
    for (const fj of failedEarlier) {
      wastedMinutes += billableMinutes(fj);
      wastedDollars += jobCostUsd(fj);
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/detectors/flakyRetryBurn.test.ts`
Expected: PASS — 3 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/analyzer/detectors/flakyRetryBurn.ts test/detectors/flakyRetryBurn.test.ts
git commit -m "feat: add flakyRetryBurn detector"
```

---

### Task 6: Detector — redundantSuperseded

**Files:**
- Create: `src/analyzer/detectors/redundantSuperseded.ts`
- Test: `test/detectors/redundantSuperseded.test.ts`

Definition: for non-default-branch runs grouped by (repo, headBranch), all but the newest run that were NOT cancelled were superseded by a newer push and should have been auto-cancelled. Their jobs' minutes are waste.

- [ ] **Step 1: Write the failing test**

```ts
// test/detectors/redundantSuperseded.test.ts
import { describe, it, expect } from "vitest";
import { redundantSuperseded } from "../../src/analyzer/detectors/redundantSuperseded";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

function r(p: Partial<WorkflowRun>): WorkflowRun {
  return {
    id: 1,
    workflowName: "ci",
    repo: "acme/app",
    headBranch: "feature",
    defaultBranch: "main",
    event: "push",
    conclusion: "success",
    createdAt: "2026-05-01T00:00:00Z",
    updatedAt: "2026-05-01T00:10:00Z",
    runAttempt: 1,
    ...p,
  };
}

function j(runId: number): WorkflowJob {
  return {
    id: runId * 10,
    runId,
    name: "build",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:10:00Z", // 10 min
    conclusion: "success",
    runAttempt: 1,
  };
}

describe("redundantSuperseded", () => {
  it("flags older non-cancelled runs on the same branch as waste", () => {
    const runs = [
      r({ id: 1, createdAt: "2026-05-01T00:00:00Z" }),
      r({ id: 2, createdAt: "2026-05-01T00:05:00Z" }),
    ];
    const [f] = redundantSuperseded(runs, [j(1), j(2)]);
    expect(f.wastedMinutes).toBe(10); // run 1 superseded by run 2
    expect(f.wastedDollars).toBe(0.08);
    expect(f.evidence.supersededRunIds).toEqual([1]);
  });

  it("ignores runs that were already cancelled", () => {
    const runs = [
      r({ id: 1, createdAt: "2026-05-01T00:00:00Z", conclusion: "cancelled" }),
      r({ id: 2, createdAt: "2026-05-01T00:05:00Z" }),
    ];
    expect(redundantSuperseded(runs, [j(1), j(2)])).toEqual([]);
  });

  it("ignores default-branch runs", () => {
    const runs = [
      r({ id: 1, headBranch: "main", createdAt: "2026-05-01T00:00:00Z" }),
      r({ id: 2, headBranch: "main", createdAt: "2026-05-01T00:05:00Z" }),
    ];
    expect(redundantSuperseded(runs, [j(1), j(2)])).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/detectors/redundantSuperseded.test.ts`
Expected: FAIL — cannot resolve detector module.

- [ ] **Step 3: Create `src/analyzer/detectors/redundantSuperseded.ts`**

```ts
import type { Finding, WorkflowJob, WorkflowRun } from "../../types";
import { billableMinutes, jobCostUsd, round2 } from "../../pricing/pricing";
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
      wastedDollars += sumBy(rj, jobCostUsd);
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/detectors/redundantSuperseded.test.ts`
Expected: PASS — 3 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/analyzer/detectors/redundantSuperseded.ts test/detectors/redundantSuperseded.test.ts
git commit -m "feat: add redundantSuperseded detector"
```

---

### Task 7: Detector — failedRunBurn

**Files:**
- Create: `src/analyzer/detectors/failedRunBurn.ts`
- Test: `test/detectors/failedRunBurn.test.ts`

Definition: total minutes/dollars spent on runs whose conclusion is `failure`. Conservative: reported as spend on red builds, with a fail-fast fix.

- [ ] **Step 1: Write the failing test**

```ts
// test/detectors/failedRunBurn.test.ts
import { describe, it, expect } from "vitest";
import { failedRunBurn } from "../../src/analyzer/detectors/failedRunBurn";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

function r(id: number, conclusion: string): WorkflowRun {
  return {
    id,
    workflowName: "ci",
    repo: "acme/app",
    headBranch: "feature",
    defaultBranch: "main",
    event: "push",
    conclusion,
    createdAt: "2026-05-01T00:00:00Z",
    updatedAt: "2026-05-01T00:10:00Z",
    runAttempt: 1,
  };
}

function j(runId: number): WorkflowJob {
  return {
    id: runId * 10,
    runId,
    name: "build",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:10:00Z", // 10 min
    conclusion: "failure",
    runAttempt: 1,
  };
}

describe("failedRunBurn", () => {
  it("sums minutes/dollars of failed runs only", () => {
    const runs = [r(1, "failure"), r(2, "success")];
    const [f] = failedRunBurn(runs, [j(1), j(2)]);
    expect(f.wastedMinutes).toBe(10);
    expect(f.wastedDollars).toBe(0.08);
    expect(f.evidence.failedRunCount).toBe(1);
  });

  it("returns nothing when no runs failed", () => {
    expect(failedRunBurn([r(1, "success")], [j(1)])).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/detectors/failedRunBurn.test.ts`
Expected: FAIL — cannot resolve detector module.

- [ ] **Step 3: Create `src/analyzer/detectors/failedRunBurn.ts`**

```ts
import type { Finding, WorkflowJob, WorkflowRun } from "../../types";
import { billableMinutes, jobCostUsd, round2 } from "../../pricing/pricing";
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
    wastedDollars += sumBy(rj, jobCostUsd);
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/detectors/failedRunBurn.test.ts`
Expected: PASS — 2 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/analyzer/detectors/failedRunBurn.ts test/detectors/failedRunBurn.test.ts
git commit -m "feat: add failedRunBurn detector"
```

---

### Task 8: Detector — criticalPathSlow

**Files:**
- Create: `src/analyzer/detectors/criticalPathSlow.ts`
- Test: `test/detectors/criticalPathSlow.test.ts`

Definition: cost-attribution only (NOT a waste claim). Ranks the top 3 job names by total cost; `wastedMinutes`/`wastedDollars` are 0 so it never inflates the headline waste number. The ranking goes in `evidence`.

- [ ] **Step 1: Write the failing test**

```ts
// test/detectors/criticalPathSlow.test.ts
import { describe, it, expect } from "vitest";
import { criticalPathSlow } from "../../src/analyzer/detectors/criticalPathSlow";
import type { WorkflowJob, WorkflowRun } from "../../src/types";

const run: WorkflowRun = {
  id: 1,
  workflowName: "ci",
  repo: "acme/app",
  headBranch: "main",
  defaultBranch: "main",
  event: "push",
  conclusion: "success",
  createdAt: "2026-05-01T00:00:00Z",
  updatedAt: "2026-05-01T00:10:00Z",
  runAttempt: 1,
};

function j(name: string, minutes: number): WorkflowJob {
  return {
    id: Math.random(),
    runId: 1,
    name,
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: new Date(
      Date.parse("2026-05-01T00:00:00Z") + minutes * 60_000,
    ).toISOString(),
    conclusion: "success",
    runAttempt: 1,
  };
}

describe("criticalPathSlow", () => {
  it("ranks top jobs by cost without claiming waste", () => {
    const jobs = [j("e2e", 30), j("e2e", 30), j("unit", 5), j("lint", 1)];
    const [f] = criticalPathSlow([run], jobs);
    expect(f.wastedDollars).toBe(0);
    expect(f.wastedMinutes).toBe(0);
    const top = f.evidence.topJobs as Array<{ name: string }>;
    expect(top[0].name).toBe("e2e");
  });

  it("returns nothing with no jobs", () => {
    expect(criticalPathSlow([run], [])).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/detectors/criticalPathSlow.test.ts`
Expected: FAIL — cannot resolve detector module.

- [ ] **Step 3: Create `src/analyzer/detectors/criticalPathSlow.ts`**

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/detectors/criticalPathSlow.test.ts`
Expected: PASS — 2 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/analyzer/detectors/criticalPathSlow.ts test/detectors/criticalPathSlow.test.ts
git commit -m "feat: add criticalPathSlow cost-attribution detector"
```

---

### Task 9: Analyzer aggregator

**Files:**
- Create: `src/analyzer/index.ts`
- Test: `test/analyze.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/analyze.test.ts
import { describe, it, expect } from "vitest";
import { analyze } from "../src/analyzer/index";
import type { WorkflowJob, WorkflowRun } from "../src/types";

const run: WorkflowRun = {
  id: 1,
  workflowName: "ci",
  repo: "acme/app",
  headBranch: "feature",
  defaultBranch: "main",
  event: "push",
  conclusion: "success",
  createdAt: "2026-05-01T00:00:00Z",
  updatedAt: "2026-05-01T00:10:00Z",
  runAttempt: 2,
};

function j(p: Partial<WorkflowJob>): WorkflowJob {
  return {
    id: Math.random(),
    runId: 1,
    name: "test",
    os: "linux",
    startedAt: "2026-05-01T00:00:00Z",
    completedAt: "2026-05-01T00:10:00Z",
    conclusion: "failure",
    runAttempt: 1,
    ...p,
  };
}

describe("analyze", () => {
  it("runs all detectors and sorts findings by wastedDollars desc", () => {
    const jobs = [
      j({ runAttempt: 1, conclusion: "failure" }),
      j({ runAttempt: 2, conclusion: "success" }),
    ];
    const findings = analyze([run], jobs);
    const detectors = findings.map((f) => f.detector);
    expect(detectors).toContain("flakyRetryBurn");
    expect(detectors).toContain("criticalPathSlow");
    for (let i = 1; i < findings.length; i++) {
      expect(findings[i - 1].wastedDollars).toBeGreaterThanOrEqual(
        findings[i].wastedDollars,
      );
    }
  });

  it("returns an empty array when there is no data", () => {
    expect(analyze([], [])).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/analyze.test.ts`
Expected: FAIL — cannot resolve `../src/analyzer/index`.

- [ ] **Step 3: Create `src/analyzer/index.ts`**

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/analyze.test.ts`
Expected: PASS — 2 tests green.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: PASS — all test files green (pricing, util, 4 detectors, analyze).

- [ ] **Step 6: Commit**

```bash
git add src/analyzer/index.ts test/analyze.test.ts
git commit -m "feat: add analyzer aggregator that runs and ranks all detectors"
```

---

### Task 10: CLI + end-to-end fixture check

**Files:**
- Create: `src/cli.ts`
- Create: `test/fixtures/sample.json`

- [ ] **Step 1: Create `test/fixtures/sample.json`**

```json
{
  "runs": [
    {
      "id": 1,
      "workflowName": "ci",
      "repo": "acme/app",
      "headBranch": "feature-x",
      "defaultBranch": "main",
      "event": "push",
      "conclusion": "success",
      "createdAt": "2026-05-01T00:00:00Z",
      "updatedAt": "2026-05-01T00:20:00Z",
      "runAttempt": 2
    },
    {
      "id": 2,
      "workflowName": "ci",
      "repo": "acme/app",
      "headBranch": "feature-x",
      "defaultBranch": "main",
      "event": "push",
      "conclusion": "success",
      "createdAt": "2026-05-01T00:10:00Z",
      "updatedAt": "2026-05-01T00:25:00Z",
      "runAttempt": 1
    }
  ],
  "jobs": [
    {
      "id": 11,
      "runId": 1,
      "name": "e2e",
      "os": "linux",
      "startedAt": "2026-05-01T00:00:00Z",
      "completedAt": "2026-05-01T00:18:00Z",
      "conclusion": "failure",
      "runAttempt": 1
    },
    {
      "id": 12,
      "runId": 1,
      "name": "e2e",
      "os": "linux",
      "startedAt": "2026-05-01T00:18:00Z",
      "completedAt": "2026-05-01T00:33:00Z",
      "conclusion": "success",
      "runAttempt": 2
    },
    {
      "id": 21,
      "runId": 2,
      "name": "e2e",
      "os": "linux",
      "startedAt": "2026-05-01T00:10:00Z",
      "completedAt": "2026-05-01T00:25:00Z",
      "conclusion": "success",
      "runAttempt": 1
    }
  ]
}
```

- [ ] **Step 2: Create `src/cli.ts`**

```ts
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
```

- [ ] **Step 3: Run the CLI against the fixture**

Run: `npx tsx src/cli.ts test/fixtures/sample.json`
Expected: prints lines for `flakyRetryBurn`, `redundantSuperseded`, `failedRunBurn`, `criticalPathSlow`, then a non-zero "Total quantified waste: $..." line. `flakyRetryBurn` should report 18 min (the failed first `e2e` attempt) and `redundantSuperseded` should report run 2's superseded `e2e` minutes.

- [ ] **Step 4: Run the full test suite once more**

Run: `npm test`
Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
git add src/cli.ts test/fixtures/sample.json
git commit -m "feat: add CLI and end-to-end fixture check"
```

---

## Self-Review

**Spec coverage:**
- "Analyzer = the product, pure functions, no I/O" → Tasks 3–9 (pure modules, isolated tests). ✓
- "Pricing isolated, table-driven, rate change = one-file edit" → Task 3 (`rates.ts` separate from `pricing.ts`). ✓
- "Conservative / under-claim" → `billableMinutes` ceil rounding (Task 3), `criticalPathSlow` claims $0 waste (Task 8). ✓
- "Findings carry $ + minutes + evidence + copy-pasteable fix" → `Finding` type (Task 2), every detector populates `fix`. ✓
- "Five detectors" → honestly reduced to four reliably-derivable ones; `cacheMiss`/`oversizedMatrix` explicitly deferred to Plan 2 (documented in Scope note) because they need step/matrix data and would otherwise produce non-credible dollar claims, which the spec's own risk section forbids. Deliberate, documented deviation. ✓
- "TDD with fixtures, integration test of the path" → every detector is TDD; Task 10 is the end-to-end fixture check (the full path that exists at this layer — webhook→DB path belongs to Plan 2). ✓
- Ingestion, dashboard, Stripe, landing page → out of scope by design; Plans 2 and 3. ✓

**Placeholder scan:** No TBD/TODO; every code step contains complete, runnable code; every command has an expected result. ✓

**Type consistency:** `WorkflowRun`/`WorkflowJob`/`Finding`/`RunnerOS` defined once (Task 2) and used unchanged everywhere. Detector signature `(runs: WorkflowRun[], jobs: WorkflowJob[]) => Finding[]` is identical across Tasks 5–9. `billableMinutes`/`jobCostUsd`/`round2` (Task 3) and `groupBy`/`sumBy` (Task 4) names used consistently. `analyze` signature matches detector composition. ✓
