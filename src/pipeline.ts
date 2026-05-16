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
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { ok: false, reason: "invalid json" };
  }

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
