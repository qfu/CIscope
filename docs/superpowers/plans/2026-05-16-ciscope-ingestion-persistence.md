# CIscope Ingestion & Persistence — Implementation Plan (Plan 2 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verify GitHub webhook signatures, normalize GitHub Actions payloads into the Plan 1 domain types, persist them to Postgres, run the Plan 1 analyzer over stored data, and persist findings — proven end-to-end by an integration test with zero external services or credentials.

**Architecture:** All GitHub and database access sits behind narrow typed interfaces. Tests use PGlite (an in-process WASM Postgres with real SQL semantics) and recorded fixture payloads, so the whole layer is testable locally with no GitHub App and no running database. A production Postgres adapter (`pg`) and a production GitHub client (Octokit) are thin I/O shims at the edges, isolated and not unit-tested.

**Tech Stack:** TypeScript, Node ≥ 20, Vitest (already configured), `@electric-sql/pglite` (test/dev DB), `pg` (prod DB adapter), `@octokit/rest` (prod GitHub client), `node:crypto` (HMAC webhook verification — no dependency).

**Builds on:** Plan 1 (merged to `master`). Reuses `src/types.ts` (`WorkflowRun`, `WorkflowJob`, `Finding`, `RunnerOS`) and `src/analyzer/index.ts` (`analyze`). Do not modify Plan 1 detector logic.

**Scope note:** This plan does NOT build the dashboard, Stripe billing, or the landing page (Plan 3). It does NOT add the `cacheMiss`/`oversizedMatrix` detectors yet; ingesting step-level data for them is a documented Plan 3+ extension. Per the recorded Plan 2 requirements: findings are computed per single repo (multi-repo grouping is enforced by always analyzing one repo at a time here), and no cross-detector aggregate total is produced (the CLI/aggregate stays per-detector; a deduped headline number is a Plan 3 dashboard concern).

---

### Task 1: Add dependencies

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Add runtime and dev dependencies**

Run:
```bash
npm install @electric-sql/pglite@^0.2.12 pg@^8.12.0
npm install -D @types/pg@^8.11.6 @octokit/rest@^21.0.2
```
Expected: installs succeed, `package.json` gains the four packages, `package-lock.json` updated.

(`@octokit/rest` is only used by the thin production GitHub client; it is a dev-time type/build dependency here and not exercised by tests.)

- [ ] **Step 2: Verify the existing suite still passes**

Run: `npm test`
Expected: 7 files / 20 tests still pass (no code changed yet).

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add pglite, pg, octokit deps for ingestion layer"
```

---

### Task 2: Webhook signature verification

**Files:**
- Create: `src/github/verify.ts`
- Test: `test/github/verify.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/github/verify.test.ts
import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { verifyWebhookSignature } from "../../src/github/verify";

const SECRET = "topsecret";
const BODY = '{"hello":"world"}';

function sign(body: string, secret: string): string {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

describe("verifyWebhookSignature", () => {
  it("accepts a correct signature", () => {
    expect(verifyWebhookSignature(BODY, sign(BODY, SECRET), SECRET)).toBe(true);
  });

  it("rejects a wrong signature", () => {
    expect(verifyWebhookSignature(BODY, sign(BODY, "other"), SECRET)).toBe(
      false,
    );
  });

  it("rejects a malformed header", () => {
    expect(verifyWebhookSignature(BODY, "garbage", SECRET)).toBe(false);
  });

  it("rejects an empty signature", () => {
    expect(verifyWebhookSignature(BODY, "", SECRET)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/github/verify.test.ts`
Expected: FAIL — cannot resolve `../../src/github/verify`.

- [ ] **Step 3: Create `src/github/verify.ts`**

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): boolean {
  if (!signatureHeader.startsWith("sha256=")) return false;
  const expected =
    "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/github/verify.test.ts`
Expected: PASS — 4 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/github/verify.ts test/github/verify.test.ts
git commit -m "feat: add HMAC-SHA256 webhook signature verification"
```

---

### Task 3: Raw GitHub payload types

**Files:**
- Create: `src/github/rawTypes.ts`

- [ ] **Step 1: Create `src/github/rawTypes.ts`**

```ts
// Minimal subset of GitHub webhook/API shapes we consume.

export interface RawRepository {
  full_name: string;
  private: boolean;
  default_branch: string;
}

export interface RawWorkflowRun {
  id: number;
  name: string;
  head_branch: string;
  event: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  run_attempt: number;
}

export interface RawWorkflowJob {
  id: number;
  run_id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string;
  completed_at: string | null;
  labels: string[];
  run_attempt: number;
}

export interface WorkflowRunEvent {
  action: string;
  workflow_run: RawWorkflowRun;
  repository: RawRepository;
  installation?: { id: number };
}

export interface WorkflowJobEvent {
  action: string;
  workflow_job: RawWorkflowJob;
  repository: RawRepository;
  installation?: { id: number };
}

export interface InstallationEvent {
  action: string;
  installation: { id: number; account: { login: string } };
  repositories?: RawRepository[];
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no output, exit 0.

- [ ] **Step 3: Commit**

```bash
git add src/github/rawTypes.ts
git commit -m "feat: add minimal raw GitHub payload types"
```

---

### Task 4: Payload normalization

**Files:**
- Create: `src/github/normalize.ts`
- Test: `test/github/normalize.test.ts`

Normalizes raw payloads into Plan 1 domain types. Runner OS is inferred from job labels (default `linux` — the cheapest rate — so an unknown label can never overclaim cost). A run with `conclusion: null` (still running) normalizes its conclusion to the empty string; detectors already treat only explicit values specially.

- [ ] **Step 1: Write the failing test**

```ts
// test/github/normalize.test.ts
import { describe, it, expect } from "vitest";
import {
  osFromLabels,
  normalizeRun,
  normalizeJob,
  normalizeInstallation,
} from "../../src/github/normalize";
import type {
  RawRepository,
  RawWorkflowRun,
  RawWorkflowJob,
  InstallationEvent,
} from "../../src/github/rawTypes";

const repo: RawRepository = {
  full_name: "acme/app",
  private: true,
  default_branch: "main",
};

describe("osFromLabels", () => {
  it("maps ubuntu to linux", () => {
    expect(osFromLabels(["ubuntu-latest"])).toBe("linux");
  });
  it("maps windows", () => {
    expect(osFromLabels(["windows-2022"])).toBe("windows");
  });
  it("maps macos", () => {
    expect(osFromLabels(["macos-14"])).toBe("macos");
  });
  it("defaults unknown labels to linux (cheapest, never overclaims)", () => {
    expect(osFromLabels(["self-hosted", "gpu"])).toBe("linux");
  });
});

describe("normalizeRun", () => {
  it("maps a raw run to a WorkflowRun", () => {
    const raw: RawWorkflowRun = {
      id: 7,
      name: "CI",
      head_branch: "feature",
      event: "push",
      status: "completed",
      conclusion: "success",
      created_at: "2026-05-01T00:00:00Z",
      updated_at: "2026-05-01T00:10:00Z",
      run_attempt: 2,
    };
    expect(normalizeRun(raw, repo)).toEqual({
      id: 7,
      workflowName: "CI",
      repo: "acme/app",
      headBranch: "feature",
      defaultBranch: "main",
      event: "push",
      conclusion: "success",
      createdAt: "2026-05-01T00:00:00Z",
      updatedAt: "2026-05-01T00:10:00Z",
      runAttempt: 2,
    });
  });

  it("normalizes a null conclusion to empty string", () => {
    const raw: RawWorkflowRun = {
      id: 8,
      name: "CI",
      head_branch: "main",
      event: "push",
      status: "in_progress",
      conclusion: null,
      created_at: "2026-05-01T00:00:00Z",
      updated_at: "2026-05-01T00:01:00Z",
      run_attempt: 1,
    };
    expect(normalizeRun(raw, repo).conclusion).toBe("");
  });
});

describe("normalizeJob", () => {
  it("maps a raw job to a WorkflowJob with OS from labels", () => {
    const raw: RawWorkflowJob = {
      id: 11,
      run_id: 7,
      name: "build",
      status: "completed",
      conclusion: "failure",
      started_at: "2026-05-01T00:00:00Z",
      completed_at: "2026-05-01T00:05:00Z",
      labels: ["windows-latest"],
      run_attempt: 1,
    };
    expect(normalizeJob(raw)).toEqual({
      id: 11,
      runId: 7,
      name: "build",
      os: "windows",
      startedAt: "2026-05-01T00:00:00Z",
      completedAt: "2026-05-01T00:05:00Z",
      conclusion: "failure",
      runAttempt: 1,
    });
  });

  it("uses started_at as completed_at when completed_at is null (zero billable)", () => {
    const raw: RawWorkflowJob = {
      id: 12,
      run_id: 7,
      name: "build",
      status: "in_progress",
      conclusion: null,
      started_at: "2026-05-01T00:00:00Z",
      completed_at: null,
      labels: ["ubuntu-latest"],
      run_attempt: 1,
    };
    const j = normalizeJob(raw);
    expect(j.completedAt).toBe("2026-05-01T00:00:00Z");
    expect(j.conclusion).toBe("");
  });
});

describe("normalizeInstallation", () => {
  it("extracts an account and its repos", () => {
    const ev: InstallationEvent = {
      action: "created",
      installation: { id: 99, account: { login: "acme" } },
      repositories: [repo],
    };
    expect(normalizeInstallation(ev)).toEqual({
      account: { installationId: 99, owner: "acme" },
      repos: [
        { fullName: "acme/app", installationId: 99, isPrivate: true, defaultBranch: "main" },
      ],
    });
  });

  it("handles an installation with no repositories", () => {
    const ev: InstallationEvent = {
      action: "created",
      installation: { id: 5, account: { login: "solo" } },
    };
    expect(normalizeInstallation(ev)).toEqual({
      account: { installationId: 5, owner: "solo" },
      repos: [],
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/github/normalize.test.ts`
Expected: FAIL — cannot resolve `../../src/github/normalize`.

- [ ] **Step 3: Create `src/github/normalize.ts`**

```ts
import type { RunnerOS, WorkflowJob, WorkflowRun } from "../types";
import type {
  InstallationEvent,
  RawRepository,
  RawWorkflowJob,
  RawWorkflowRun,
} from "./rawTypes";

export interface AccountRow {
  installationId: number;
  owner: string;
}

export interface RepoRow {
  fullName: string;
  installationId: number;
  isPrivate: boolean;
  defaultBranch: string;
}

export function osFromLabels(labels: string[]): RunnerOS {
  for (const label of labels) {
    const l = label.toLowerCase();
    if (l.includes("windows")) return "windows";
    if (l.includes("macos") || l.includes("mac-")) return "macos";
    if (l.includes("ubuntu") || l.includes("linux")) return "linux";
  }
  return "linux";
}

export function normalizeRun(
  raw: RawWorkflowRun,
  repo: RawRepository,
): WorkflowRun {
  return {
    id: raw.id,
    workflowName: raw.name,
    repo: repo.full_name,
    headBranch: raw.head_branch,
    defaultBranch: repo.default_branch,
    event: raw.event,
    conclusion: raw.conclusion ?? "",
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    runAttempt: raw.run_attempt,
  };
}

export function normalizeJob(raw: RawWorkflowJob): WorkflowJob {
  return {
    id: raw.id,
    runId: raw.run_id,
    name: raw.name,
    os: osFromLabels(raw.labels),
    startedAt: raw.started_at,
    completedAt: raw.completed_at ?? raw.started_at,
    conclusion: raw.conclusion ?? "",
    runAttempt: raw.run_attempt,
  };
}

export function normalizeInstallation(ev: InstallationEvent): {
  account: AccountRow;
  repos: RepoRow[];
} {
  const installationId = ev.installation.id;
  return {
    account: { installationId, owner: ev.installation.account.login },
    repos: (ev.repositories ?? []).map((r) => ({
      fullName: r.full_name,
      installationId,
      isPrivate: r.private,
      defaultBranch: r.default_branch,
    })),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/github/normalize.test.ts`
Expected: PASS — all describe blocks green.

- [ ] **Step 5: Commit**

```bash
git add src/github/normalize.ts test/github/normalize.test.ts
git commit -m "feat: add GitHub payload normalization to domain types"
```

---

### Task 5: Database port + schema + PGlite adapter

**Files:**
- Create: `src/db/database.ts`
- Create: `src/db/schema.ts`
- Create: `src/db/pglite.ts`
- Test: `test/db/migrate.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/db/migrate.test.ts
import { describe, it, expect } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";

describe("migrate", () => {
  it("creates all tables idempotently", async () => {
    const db = newPgliteDatabase();
    await migrate(db);
    await migrate(db); // idempotent
    const res = await db.query(
      "select table_name from information_schema.tables where table_schema='public' order by table_name",
    );
    const names = res.rows.map((r) => r.table_name);
    expect(names).toEqual([
      "accounts",
      "findings",
      "repos",
      "workflow_jobs",
      "workflow_runs",
    ]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/db/migrate.test.ts`
Expected: FAIL — cannot resolve `../../src/db/pglite`.

- [ ] **Step 3: Create `src/db/database.ts`**

```ts
export interface QueryResult {
  rows: any[];
}

export interface Database {
  query(sql: string, params?: unknown[]): Promise<QueryResult>;
  exec(sql: string): Promise<void>;
}
```

- [ ] **Step 4: Create `src/db/schema.ts`**

```ts
import type { Database } from "./database";

export const SCHEMA_SQL = `
create table if not exists accounts (
  installation_id bigint primary key,
  owner text not null,
  stripe_customer_id text,
  subscription_status text not null default 'none',
  trial_end timestamptz
);
create table if not exists repos (
  full_name text primary key,
  installation_id bigint not null,
  is_private boolean not null,
  default_branch text not null
);
create table if not exists workflow_runs (
  id bigint primary key,
  repo text not null,
  workflow_name text not null,
  head_branch text not null,
  default_branch text not null,
  event text not null,
  conclusion text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  run_attempt int not null
);
create table if not exists workflow_jobs (
  id bigint primary key,
  run_id bigint not null,
  name text not null,
  os text not null,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  conclusion text not null,
  run_attempt int not null,
  runner_multiplier real
);
create table if not exists findings (
  id bigserial primary key,
  repo text not null,
  detector text not null,
  wasted_minutes real not null,
  wasted_dollars real not null,
  evidence jsonb not null,
  fix text not null,
  generated_at timestamptz not null default now()
);
`;

export async function migrate(db: Database): Promise<void> {
  await db.exec(SCHEMA_SQL);
}
```

- [ ] **Step 5: Create `src/db/pglite.ts`**

```ts
import { PGlite } from "@electric-sql/pglite";
import type { Database, QueryResult } from "./database";

export function newPgliteDatabase(): Database {
  const pg = new PGlite();
  return {
    async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
      const res = await pg.query(sql, params);
      return { rows: res.rows as any[] };
    },
    async exec(sql: string): Promise<void> {
      await pg.exec(sql);
    },
  };
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run test/db/migrate.test.ts`
Expected: PASS — table list matches exactly.

- [ ] **Step 7: Commit**

```bash
git add src/db/database.ts src/db/schema.ts src/db/pglite.ts test/db/migrate.test.ts
git commit -m "feat: add database port, schema, and pglite adapter"
```

---

### Task 6: Repositories (persistence + domain mapping)

**Files:**
- Create: `src/db/repositories.ts`
- Test: `test/db/repositories.test.ts`

Upserts are idempotent (`on conflict ... do update`). Read functions map rows back into Plan 1 domain types, converting timestamps to ISO strings so the analyzer receives exactly the shape it expects.

- [ ] **Step 1: Write the failing test**

```ts
// test/db/repositories.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import type { Database } from "../../src/db/database";
import {
  upsertAccount,
  upsertRepo,
  upsertRun,
  upsertJob,
  getRunsForRepo,
  getJobsForRepo,
  saveFindings,
  getFindings,
} from "../../src/db/repositories";
import type { WorkflowJob, WorkflowRun, Finding } from "../../src/types";

const run: WorkflowRun = {
  id: 1,
  workflowName: "ci",
  repo: "acme/app",
  headBranch: "feature",
  defaultBranch: "main",
  event: "push",
  conclusion: "success",
  createdAt: "2026-05-01T00:00:00.000Z",
  updatedAt: "2026-05-01T00:10:00.000Z",
  runAttempt: 1,
};

const job: WorkflowJob = {
  id: 11,
  runId: 1,
  name: "build",
  os: "linux",
  startedAt: "2026-05-01T00:00:00.000Z",
  completedAt: "2026-05-01T00:05:00.000Z",
  conclusion: "success",
  runAttempt: 1,
};

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
});

describe("repositories", () => {
  it("upserts and reads back a run (idempotent)", async () => {
    await upsertRun(db, run);
    await upsertRun(db, { ...run, conclusion: "failure" }); // same id, updated
    const runs = await getRunsForRepo(db, "acme/app");
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual({ ...run, conclusion: "failure" });
  });

  it("upserts and reads back jobs scoped by repo via run join", async () => {
    await upsertRun(db, run);
    await upsertJob(db, job);
    await upsertJob(db, job); // idempotent
    const jobs = await getJobsForRepo(db, "acme/app");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toEqual(job);
  });

  it("does not return jobs from other repos", async () => {
    await upsertRun(db, run);
    await upsertRun(db, { ...run, id: 2, repo: "other/repo" });
    await upsertJob(db, job);
    await upsertJob(db, { ...job, id: 22, runId: 2 });
    const jobs = await getJobsForRepo(db, "acme/app");
    expect(jobs.map((j) => j.id)).toEqual([11]);
  });

  it("upserts account and repo without error", async () => {
    await upsertAccount(db, { installationId: 9, owner: "acme" });
    await upsertRepo(db, {
      fullName: "acme/app",
      installationId: 9,
      isPrivate: true,
      defaultBranch: "main",
    });
    const res = await db.query("select count(*)::int as n from repos");
    expect(res.rows[0].n).toBe(1);
  });

  it("replaces findings for a repo on save", async () => {
    const f: Finding = {
      detector: "flakyRetryBurn",
      repo: "acme/app",
      wastedMinutes: 10,
      wastedDollars: 0.08,
      evidence: { count: 1 },
      fix: "fix it",
    };
    await saveFindings(db, "acme/app", [f]);
    await saveFindings(db, "acme/app", [{ ...f, wastedDollars: 0.16 }]);
    const got = await getFindings(db, "acme/app");
    expect(got).toHaveLength(1);
    expect(got[0].wastedDollars).toBe(0.16);
    expect(got[0].evidence).toEqual({ count: 1 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/db/repositories.test.ts`
Expected: FAIL — cannot resolve `../../src/db/repositories`.

- [ ] **Step 3: Create `src/db/repositories.ts`**

```ts
import type { Database } from "./database";
import type { Finding, WorkflowJob, WorkflowRun } from "../types";
import type { AccountRow, RepoRow } from "../github/normalize";

function iso(value: unknown): string {
  return new Date(value as string).toISOString();
}

export async function upsertAccount(
  db: Database,
  a: AccountRow,
): Promise<void> {
  await db.query(
    `insert into accounts (installation_id, owner) values ($1, $2)
     on conflict (installation_id) do update set owner = excluded.owner`,
    [a.installationId, a.owner],
  );
}

export async function upsertRepo(db: Database, r: RepoRow): Promise<void> {
  await db.query(
    `insert into repos (full_name, installation_id, is_private, default_branch)
     values ($1, $2, $3, $4)
     on conflict (full_name) do update set
       installation_id = excluded.installation_id,
       is_private = excluded.is_private,
       default_branch = excluded.default_branch`,
    [r.fullName, r.installationId, r.isPrivate, r.defaultBranch],
  );
}

export async function upsertRun(db: Database, r: WorkflowRun): Promise<void> {
  await db.query(
    `insert into workflow_runs
       (id, repo, workflow_name, head_branch, default_branch, event,
        conclusion, created_at, updated_at, run_attempt)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     on conflict (id) do update set
       repo=excluded.repo, workflow_name=excluded.workflow_name,
       head_branch=excluded.head_branch, default_branch=excluded.default_branch,
       event=excluded.event, conclusion=excluded.conclusion,
       created_at=excluded.created_at, updated_at=excluded.updated_at,
       run_attempt=excluded.run_attempt`,
    [
      r.id, r.repo, r.workflowName, r.headBranch, r.defaultBranch, r.event,
      r.conclusion, r.createdAt, r.updatedAt, r.runAttempt,
    ],
  );
}

export async function upsertJob(db: Database, j: WorkflowJob): Promise<void> {
  await db.query(
    `insert into workflow_jobs
       (id, run_id, name, os, started_at, completed_at, conclusion,
        run_attempt, runner_multiplier)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (id) do update set
       run_id=excluded.run_id, name=excluded.name, os=excluded.os,
       started_at=excluded.started_at, completed_at=excluded.completed_at,
       conclusion=excluded.conclusion, run_attempt=excluded.run_attempt,
       runner_multiplier=excluded.runner_multiplier`,
    [
      j.id, j.runId, j.name, j.os, j.startedAt, j.completedAt, j.conclusion,
      j.runAttempt, j.runnerMultiplier ?? null,
    ],
  );
}

export async function getRunsForRepo(
  db: Database,
  repo: string,
): Promise<WorkflowRun[]> {
  const res = await db.query(
    `select * from workflow_runs where repo = $1 order by id`,
    [repo],
  );
  return res.rows.map((row) => ({
    id: Number(row.id),
    workflowName: row.workflow_name,
    repo: row.repo,
    headBranch: row.head_branch,
    defaultBranch: row.default_branch,
    event: row.event,
    conclusion: row.conclusion,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    runAttempt: Number(row.run_attempt),
  }));
}

export async function getJobsForRepo(
  db: Database,
  repo: string,
): Promise<WorkflowJob[]> {
  const res = await db.query(
    `select j.* from workflow_jobs j
     join workflow_runs r on r.id = j.run_id
     where r.repo = $1 order by j.id`,
    [repo],
  );
  return res.rows.map((row) => {
    const job: WorkflowJob = {
      id: Number(row.id),
      runId: Number(row.run_id),
      name: row.name,
      os: row.os,
      startedAt: iso(row.started_at),
      completedAt: iso(row.completed_at),
      conclusion: row.conclusion,
      runAttempt: Number(row.run_attempt),
    };
    if (row.runner_multiplier != null) {
      job.runnerMultiplier = Number(row.runner_multiplier);
    }
    return job;
  });
}

export async function saveFindings(
  db: Database,
  repo: string,
  findings: Finding[],
): Promise<void> {
  await db.query(`delete from findings where repo = $1`, [repo]);
  for (const f of findings) {
    await db.query(
      `insert into findings
         (repo, detector, wasted_minutes, wasted_dollars, evidence, fix)
       values ($1,$2,$3,$4,$5,$6)`,
      [
        f.repo,
        f.detector,
        f.wastedMinutes,
        f.wastedDollars,
        JSON.stringify(f.evidence),
        f.fix,
      ],
    );
  }
}

export async function getFindings(
  db: Database,
  repo: string,
): Promise<Finding[]> {
  const res = await db.query(
    `select * from findings where repo = $1 order by wasted_dollars desc, id`,
    [repo],
  );
  return res.rows.map((row) => ({
    detector: row.detector,
    repo: row.repo,
    wastedMinutes: Number(row.wasted_minutes),
    wastedDollars: Number(row.wasted_dollars),
    evidence:
      typeof row.evidence === "string"
        ? JSON.parse(row.evidence)
        : row.evidence,
    fix: row.fix,
  }));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/db/repositories.test.ts`
Expected: PASS — 5 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/db/repositories.ts test/db/repositories.test.ts
git commit -m "feat: add repositories with idempotent upserts and domain mapping"
```

---

### Task 7: GitHub client interface + fake

**Files:**
- Create: `src/github/client.ts`
- Test: `test/github/client.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/github/client.test.ts
import { describe, it, expect } from "vitest";
import { FakeGitHubClient } from "../../src/github/client";
import type { RawWorkflowRun, RawWorkflowJob } from "../../src/github/rawTypes";

const run: RawWorkflowRun = {
  id: 1,
  name: "ci",
  head_branch: "main",
  event: "push",
  status: "completed",
  conclusion: "success",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:05:00Z",
  run_attempt: 1,
};
const job: RawWorkflowJob = {
  id: 11,
  run_id: 1,
  name: "build",
  status: "completed",
  conclusion: "success",
  started_at: "2026-05-01T00:00:00Z",
  completed_at: "2026-05-01T00:05:00Z",
  labels: ["ubuntu-latest"],
  run_attempt: 1,
};

describe("FakeGitHubClient", () => {
  it("returns seeded runs for a repo", async () => {
    const c = new FakeGitHubClient({ "acme/app": { runs: [run], jobs: { 1: [job] } } });
    expect(await c.listWorkflowRuns("acme/app")).toEqual([run]);
    expect(await c.listJobsForRun("acme/app", 1)).toEqual([job]);
  });

  it("returns empty arrays for unknown repo/run", async () => {
    const c = new FakeGitHubClient({});
    expect(await c.listWorkflowRuns("nope/none")).toEqual([]);
    expect(await c.listJobsForRun("nope/none", 999)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/github/client.test.ts`
Expected: FAIL — cannot resolve `../../src/github/client`.

- [ ] **Step 3: Create `src/github/client.ts`**

```ts
import type { RawWorkflowJob, RawWorkflowRun } from "./rawTypes";

export interface GitHubClient {
  listWorkflowRuns(repo: string): Promise<RawWorkflowRun[]>;
  listJobsForRun(repo: string, runId: number): Promise<RawWorkflowJob[]>;
}

export interface FakeRepoData {
  runs: RawWorkflowRun[];
  jobs: Record<number, RawWorkflowJob[]>;
}

export class FakeGitHubClient implements GitHubClient {
  constructor(private readonly data: Record<string, FakeRepoData>) {}

  async listWorkflowRuns(repo: string): Promise<RawWorkflowRun[]> {
    return this.data[repo]?.runs ?? [];
  }

  async listJobsForRun(
    repo: string,
    runId: number,
  ): Promise<RawWorkflowJob[]> {
    return this.data[repo]?.jobs[runId] ?? [];
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/github/client.test.ts`
Expected: PASS — 2 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/github/client.ts test/github/client.test.ts
git commit -m "feat: add GitHubClient interface and in-memory fake"
```

---

### Task 8: Backfill

**Files:**
- Create: `src/github/backfill.ts`
- Test: `test/github/backfill.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/github/backfill.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { FakeGitHubClient } from "../../src/github/client";
import { backfillRepo } from "../../src/github/backfill";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import { getRunsForRepo, getJobsForRepo, upsertRepo } from "../../src/db/repositories";
import type { Database } from "../../src/db/database";
import type { RawWorkflowRun, RawWorkflowJob } from "../../src/github/rawTypes";

const run: RawWorkflowRun = {
  id: 1, name: "ci", head_branch: "feature", event: "push",
  status: "completed", conclusion: "success",
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:05:00Z",
  run_attempt: 1,
};
const job: RawWorkflowJob = {
  id: 11, run_id: 1, name: "build", status: "completed", conclusion: "success",
  started_at: "2026-05-01T00:00:00Z", completed_at: "2026-05-01T00:05:00Z",
  labels: ["ubuntu-latest"], run_attempt: 1,
};

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
  await upsertRepo(db, {
    fullName: "acme/app", installationId: 1, isPrivate: true, defaultBranch: "main",
  });
});

describe("backfillRepo", () => {
  it("pulls runs and jobs via the client and persists them", async () => {
    const client = new FakeGitHubClient({
      "acme/app": { runs: [run], jobs: { 1: [job] } },
    });
    const count = await backfillRepo(client, db, "acme/app", "main");
    expect(count).toEqual({ runs: 1, jobs: 1 });
    expect(await getRunsForRepo(db, "acme/app")).toHaveLength(1);
    expect(await getJobsForRepo(db, "acme/app")).toHaveLength(1);
  });

  it("is idempotent across repeated backfills", async () => {
    const client = new FakeGitHubClient({
      "acme/app": { runs: [run], jobs: { 1: [job] } },
    });
    await backfillRepo(client, db, "acme/app", "main");
    await backfillRepo(client, db, "acme/app", "main");
    expect(await getRunsForRepo(db, "acme/app")).toHaveLength(1);
    expect(await getJobsForRepo(db, "acme/app")).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/github/backfill.test.ts`
Expected: FAIL — cannot resolve `../../src/github/backfill`.

- [ ] **Step 3: Create `src/github/backfill.ts`**

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/github/backfill.test.ts`
Expected: PASS — 2 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/github/backfill.ts test/github/backfill.test.ts
git commit -m "feat: add repo backfill over the GitHub client interface"
```

---

### Task 9: Ingestion pipeline + analyze-and-store

**Files:**
- Create: `src/pipeline.ts`
- Test: `test/pipeline.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/pipeline.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { createHmac } from "node:crypto";
import { newPgliteDatabase } from "../src/db/pglite";
import { migrate } from "../src/db/schema";
import { ingestWebhook, analyzeRepo } from "../src/pipeline";
import { getRunsForRepo, getJobsForRepo, getFindings } from "../src/db/repositories";
import type { Database } from "../src/db/database";

const SECRET = "whsec";
function sign(body: string): string {
  return "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");
}

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
});

const repo = { full_name: "acme/app", private: true, default_branch: "main" };

describe("ingestWebhook", () => {
  it("rejects an invalid signature", async () => {
    const body = JSON.stringify({ action: "completed" });
    const res = await ingestWebhook(
      db, "workflow_run", body, "sha256=bad", SECRET,
    );
    expect(res.ok).toBe(false);
  });

  it("ingests a workflow_run then a workflow_job", async () => {
    const runBody = JSON.stringify({
      action: "completed",
      workflow_run: {
        id: 1, name: "ci", head_branch: "feature", event: "push",
        status: "completed", conclusion: "success",
        created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:18:00Z",
        run_attempt: 1,
      },
      repository: repo,
    });
    expect((await ingestWebhook(db, "workflow_run", runBody, sign(runBody), SECRET)).ok).toBe(true);

    const jobBody = JSON.stringify({
      action: "completed",
      workflow_job: {
        id: 11, run_id: 1, name: "build", status: "completed",
        conclusion: "failure", started_at: "2026-05-01T00:00:00Z",
        completed_at: "2026-05-01T00:18:00Z", labels: ["ubuntu-latest"],
        run_attempt: 1,
      },
      repository: repo,
    });
    expect((await ingestWebhook(db, "workflow_job", jobBody, sign(jobBody), SECRET)).ok).toBe(true);

    expect(await getRunsForRepo(db, "acme/app")).toHaveLength(1);
    expect(await getJobsForRepo(db, "acme/app")).toHaveLength(1);
  });

  it("ingests an installation event creating account and repos", async () => {
    const body = JSON.stringify({
      action: "created",
      installation: { id: 42, account: { login: "acme" } },
      repositories: [repo],
    });
    const res = await ingestWebhook(db, "installation", body, sign(body), SECRET);
    expect(res.ok).toBe(true);
    const n = await db.query("select count(*)::int as n from repos");
    expect(n.rows[0].n).toBe(1);
  });
});

describe("analyzeRepo", () => {
  it("analyzes stored data and persists findings", async () => {
    // run with a flaky retry: attempt 1 failed (18 min), attempt 2 succeeded
    const runBody = JSON.stringify({
      action: "completed",
      workflow_run: {
        id: 1, name: "ci", head_branch: "feature", event: "push",
        status: "completed", conclusion: "success",
        created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:33:00Z",
        run_attempt: 2,
      },
      repository: repo,
    });
    await ingestWebhook(db, "workflow_run", runBody, sign(runBody), SECRET);
    for (const j of [
      { id: 11, attempt: 1, concl: "failure", end: "2026-05-01T00:18:00Z" },
      { id: 12, attempt: 2, concl: "success", end: "2026-05-01T00:33:00Z" },
    ]) {
      const jb = JSON.stringify({
        action: "completed",
        workflow_job: {
          id: j.id, run_id: 1, name: "e2e", status: "completed",
          conclusion: j.concl, started_at: "2026-05-01T00:00:00Z",
          completed_at: j.end, labels: ["ubuntu-latest"], run_attempt: j.attempt,
        },
        repository: repo,
      });
      await ingestWebhook(db, "workflow_job", jb, sign(jb), SECRET);
    }
    const findings = await analyzeRepo(db, "acme/app");
    const flaky = findings.find((f) => f.detector === "flakyRetryBurn");
    expect(flaky).toBeDefined();
    expect(flaky!.wastedMinutes).toBe(18);
    expect(flaky!.wastedDollars).toBe(0.14);

    const stored = await getFindings(db, "acme/app");
    expect(stored.find((f) => f.detector === "flakyRetryBurn")).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/pipeline.test.ts`
Expected: FAIL — cannot resolve `../src/pipeline`.

- [ ] **Step 3: Create `src/pipeline.ts`**

```ts
import type { Database } from "./db/database";
import type { Finding } from "./types";
import { verifyWebhookSignature } from "./github/verify";
import {
  normalizeInstallation,
  normalizeJob,
  normalizeRun,
} from "./github/normalize";
import {
  upsertAccount,
  upsertJob,
  upsertRepo,
  upsertRun,
  getJobsForRepo,
  getRunsForRepo,
  saveFindings,
} from "./db/repositories";
import type {
  InstallationEvent,
  WorkflowJobEvent,
  WorkflowRunEvent,
} from "./github/rawTypes";
import { analyze } from "./analyzer/index";

export interface IngestResult {
  ok: boolean;
  reason?: string;
}

export async function ingestWebhook(
  db: Database,
  eventName: string,
  rawBody: string,
  signature: string,
  secret: string,
): Promise<IngestResult> {
  if (!verifyWebhookSignature(rawBody, signature, secret)) {
    return { ok: false, reason: "invalid signature" };
  }
  const payload = JSON.parse(rawBody);

  if (eventName === "workflow_run") {
    const ev = payload as WorkflowRunEvent;
    await upsertRun(db, normalizeRun(ev.workflow_run, ev.repository));
    return { ok: true };
  }
  if (eventName === "workflow_job") {
    const ev = payload as WorkflowJobEvent;
    await upsertJob(db, normalizeJob(ev.workflow_job));
    return { ok: true };
  }
  if (eventName === "installation" || eventName === "installation_repositories") {
    const ev = payload as InstallationEvent;
    const { account, repos } = normalizeInstallation(ev);
    await upsertAccount(db, account);
    for (const r of repos) await upsertRepo(db, r);
    return { ok: true };
  }
  return { ok: true, reason: "ignored event" };
}

export async function analyzeRepo(
  db: Database,
  repo: string,
): Promise<Finding[]> {
  const runs = await getRunsForRepo(db, repo);
  const jobs = await getJobsForRepo(db, repo);
  const findings = analyze(runs, jobs);
  await saveFindings(db, repo, findings);
  return findings;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/pipeline.test.ts`
Expected: PASS — all tests green. (The `flakyRetryBurn` value 18 min / $0.14 reuses the exact Plan 1 math, proving the analyzer runs unmodified over persisted data.)

- [ ] **Step 5: Commit**

```bash
git add src/pipeline.ts test/pipeline.test.ts
git commit -m "feat: add webhook ingestion pipeline and analyze-and-store"
```

---

### Task 10: Production adapters (thin I/O shims)

**Files:**
- Create: `src/db/pg.ts`
- Create: `src/github/octokitClient.ts`
- Test: `test/adapters.smoke.test.ts`

These are the only modules that touch real I/O. They are deliberately tiny and verified only by an import/shape smoke test (no network/DB in CI). Real wiring happens at deploy (Plan 3).

- [ ] **Step 1: Write the failing test**

```ts
// test/adapters.smoke.test.ts
import { describe, it, expect } from "vitest";
import { newPgDatabase } from "../src/db/pg";
import { OctokitGitHubClient } from "../src/github/octokitClient";

describe("production adapters shape", () => {
  it("newPgDatabase returns a Database-shaped object", () => {
    const db = newPgDatabase("postgres://user:pass@localhost:5432/db");
    expect(typeof db.query).toBe("function");
    expect(typeof db.exec).toBe("function");
  });

  it("OctokitGitHubClient implements the GitHubClient methods", () => {
    const c = new OctokitGitHubClient("fake-token");
    expect(typeof c.listWorkflowRuns).toBe("function");
    expect(typeof c.listJobsForRun).toBe("function");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/adapters.smoke.test.ts`
Expected: FAIL — cannot resolve `../src/db/pg`.

- [ ] **Step 3: Create `src/db/pg.ts`**

```ts
import { Pool } from "pg";
import type { Database, QueryResult } from "./database";

export function newPgDatabase(connectionString: string): Database {
  const pool = new Pool({ connectionString });
  return {
    async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
      const res = await pool.query(sql, params as any[]);
      return { rows: res.rows };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
  };
}
```

- [ ] **Step 4: Create `src/github/octokitClient.ts`**

```ts
import { Octokit } from "@octokit/rest";
import type { GitHubClient } from "./client";
import type { RawWorkflowJob, RawWorkflowRun } from "./rawTypes";

export class OctokitGitHubClient implements GitHubClient {
  private readonly octokit: Octokit;

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
  }

  async listWorkflowRuns(repo: string): Promise<RawWorkflowRun[]> {
    const [owner, name] = repo.split("/");
    const res = await this.octokit.paginate(
      this.octokit.actions.listWorkflowRunsForRepo,
      { owner: owner!, repo: name!, per_page: 100 },
    );
    return res as unknown as RawWorkflowRun[];
  }

  async listJobsForRun(
    repo: string,
    runId: number,
  ): Promise<RawWorkflowJob[]> {
    const [owner, name] = repo.split("/");
    const res = await this.octokit.paginate(
      this.octokit.actions.listJobsForWorkflowRunAttempt,
      { owner: owner!, repo: name!, run_id: runId, attempt_number: 1, per_page: 100 },
    );
    return res as unknown as RawWorkflowJob[];
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run test/adapters.smoke.test.ts`
Expected: PASS — 2 tests green (constructors do not open connections eagerly; `pg.Pool` is lazy and Octokit construction is offline).

- [ ] **Step 6: Run the FULL suite + typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: all test files pass (Plan 1 + Plan 2), `tsc` exits 0 with no output.

- [ ] **Step 7: Commit**

```bash
git add src/db/pg.ts src/github/octokitClient.ts test/adapters.smoke.test.ts
git commit -m "feat: add thin production pg and octokit adapters"
```

---

## Self-Review

**Spec coverage (against `2026-05-16-ciscope-ci-cost-optimizer-design.md`):**
- §4 `github/` (App auth, API client, webhook verification, payload normalization) → Tasks 2,3,4,7,10. ✓ (Installation-token minting is a deploy-time concern wired in Plan 3; the client takes a token.)
- §4 `db/` (persistence of normalized records and findings) → Tasks 5,6,10. ✓
- §4 ingestion (live webhooks + backfill) → Tasks 8,9. ✓
- §4 "no LLM" → nothing added uses AI. ✓
- §5 data model (Account, Repo, WorkflowRun, WorkflowJob, Finding) → Task 5 schema. ✓
- §7 data flow steps 2–5 (install→account/repos, backfill, live webhooks, analyzer over stored data, persist findings) → Tasks 8,9. ✓ (Steps 1,6,7 — OAuth UI, dashboard, Stripe gate — are Plan 3.)
- §11 "Integration test the webhook → normalize → persist → analyze path with a recorded payload" → Task 9 `analyzeRepo` test (webhook → normalize → persist → analyze → stored findings). ✓
- §10 risk "analyzer correctness" honored: Task 9 asserts the exact Plan 1 numbers (18 min / $0.14) flow through unchanged. ✓
- Recorded Plan 2 requirements: single-repo analysis enforced (`analyzeRepo(db, repo)` scopes by repo; `getJobsForRepo` joins on `r.repo = $1`); no cross-detector aggregate total introduced. ✓ Multi-repo correctness verified by the "does not return jobs from other repos" test (Task 6).
- Out of scope (dashboard/Stripe/landing/cacheMiss/oversizedMatrix) → correctly excluded, stated in Scope note. ✓

**Placeholder scan:** No TBD/TODO; every code step has complete runnable code; every command has an expected result. No "similar to Task N" references. ✓

**Type consistency:** `Database`/`QueryResult` (Task 5) used unchanged in Tasks 6,9,10. `AccountRow`/`RepoRow` defined in `normalize.ts` (Task 4) and consumed by `repositories.ts` (Task 6). `GitHubClient` (Task 7) implemented by `FakeGitHubClient` (Task 7) and `OctokitGitHubClient` (Task 10), consumed by `backfillRepo` (Task 8). `WorkflowRun`/`WorkflowJob`/`Finding` reused from Plan 1 `src/types.ts` unchanged. `ingestWebhook`/`analyzeRepo` signatures in `pipeline.ts` (Task 9) match their tests. Repository function names (`upsertRun`, `upsertJob`, `upsertAccount`, `upsertRepo`, `getRunsForRepo`, `getJobsForRepo`, `saveFindings`, `getFindings`) are identical across Tasks 6, 8, 9. ✓
