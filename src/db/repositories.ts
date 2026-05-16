import type { Database } from "./database";
import type { Finding, WorkflowJob, WorkflowRun } from "../types";
import type { AccountRow, RepoRow } from "../github/normalize";

function iso(value: unknown): string {
  if (value == null) {
    throw new Error("unexpected null timestamp from database");
  }
  const d = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`unexpected invalid timestamp: ${String(value)}`);
  }
  return d.toISOString();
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

export interface AccountBillingRow {
  subscriptionStatus: string;
  trialEnd: Date | null;
}

export async function getAccountBilling(
  db: Database,
  installationId: number,
): Promise<AccountBillingRow | null> {
  const res = await db.query(
    `select subscription_status, trial_end from accounts
     where installation_id = $1`,
    [installationId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    subscriptionStatus: row.subscription_status,
    trialEnd: row.trial_end == null ? null : new Date(row.trial_end),
  };
}

export async function setSubscription(
  db: Database,
  installationId: number,
  status: string,
  trialEnd: Date | null,
): Promise<void> {
  await db.query(
    `update accounts set subscription_status = $2, trial_end = $3
     where installation_id = $1`,
    [installationId, status, trialEnd === null ? null : trialEnd.toISOString()],
  );
}
