# CIscope — GitHub Actions Cost & Time Optimizer

**Date:** 2026-05-16
**Status:** Design approved, pending spec review
**Name:** "CIscope" is a working placeholder, not final.

## 1. Goal

Ship a self-serve product that earns monthly recurring revenue from a developer
audience by removing a painful, quantifiable, recurring cost: wasted GitHub
Actions minutes and money.

The product is the means; the success metric is paying subscribers, not lines of
code. The build does not earn MRR — the launch to the user's developer audience
plus a self-evident ROI message does. This spec covers only the buildable
product and its launch asset.

## 2. Target user and willingness to pay

- **Pays:** teams running CI on **private repos** and/or **larger / macOS
  runners**, where Actions minutes are billed real money ($0.008–$0.08/min) and
  monthly spend is commonly $500–$2,000.
- **Does not pay (acknowledged):** public-repo-only OSS — they get time/speed
  insight but no dollar pain. Not the paying target; the product is honest about
  this and does not pretend otherwise in the UI.
- **Buying trigger:** the dashboard shows a dollar figure of waste larger than
  the subscription price. "You are wasting $430/mo; this costs $29/mo."

## 3. Constraints (locked during brainstorming)

- GitHub-native, **read-only** App scopes (`actions: read`, `metadata: read`).
  No code/write access requested — minimizes install friction and trust ask.
- Self-serve only. No sales motion, no human onboarding.
- **No LLM / no AI** anywhere in v1. Pure deterministic analytics. Near-zero
  operating cost, high margin.
- **Stripe-first** billing. GitHub Marketplace listing is explicitly deferred to
  a later channel, not v1.
- Solo-maintainable: one repo, one deploy, boring well-understood stack.

## 4. Architecture

Single **Next.js** application (App Router) serving three concerns from one
deployable:

1. **Web dashboard** — authenticated UI (GitHub OAuth login).
2. **API + webhook routes** — receives GitHub App webhooks, serves dashboard
   data.
3. **Background work** — backfill job on install + periodic reconciliation
   (invoked via a scheduled trigger; see Components).

**Datastore:** Postgres (managed free tier such as Neon or Supabase). No Redis,
no queue in v1 — webhook handlers write directly; backfill is a bounded
sequential job.

**External dependencies:** GitHub REST API (Actions endpoints), Stripe API.
No AI provider.

### Component boundaries

- `github/` — GitHub App auth (installation tokens), API client, webhook
  signature verification, payload normalization. Input: raw webhook / API
  responses. Output: normalized `WorkflowRun` / `WorkflowJob` records.
- `analyzer/` — **the actual product.** Pure functions. Input: normalized run
  and job records for a repo/time window. Output: a list of `Finding` objects
  (`type`, `wastedMinutes`, `wastedDollars`, `evidence`, `fix`). No I/O, no
  framework, no DB — fully unit-testable in isolation.
- `pricing/` — maps runner OS/size + minutes → dollars using GitHub's published
  per-minute rates. Pure, table-driven, isolated so rate changes are a one-file
  edit.
- `db/` — persistence of normalized records and computed findings. Thin.
- `billing/` — Stripe customer/subscription lifecycle, trial + entitlement gate.
- `web/` — dashboard pages and the public landing page.

A consumer of `analyzer/` must understand it from its signature alone:
`analyze(runs, jobs, pricing) -> Finding[]`. Internals (each detector) can change
without touching callers.

## 5. Data model (essential fields only)

- **Account** — GitHub installation id, org/owner, Stripe customer id,
  subscription status, trial end.
- **Repo** — belongs to Account; name; private/public; default branch.
- **WorkflowRun** — repo, workflow name, run id, head sha, branch, event,
  status/conclusion, created/updated, run attempt.
- **WorkflowJob** — run, job name, runner os + label/size, started/completed,
  billable minutes, conclusion, was-retry flag.
- **Finding** — repo, detector type, window, wasted minutes, wasted dollars,
  evidence blob, fix text, generated-at.

## 6. Analyzer detectors (v1 set)

Each detector is an independent pure function returning zero or more `Finding`s.
v1 ships these five; the set is extensible without architectural change.

1. **Cache-miss waste** — recurring jobs whose duration distribution indicates
   no/ineffective dependency caching → estimated minutes saved with caching.
2. **Redundant superseded runs** — multiple in-flight runs for the same
   branch/PR where older commits were not auto-cancelled (missing
   concurrency-cancel) → minutes burned on obsolete commits.
3. **Oversized matrix** — matrix legs that always pass quickly / are
   low-signal relative to cost → candidate reductions.
4. **Retry / flaky burn** — minutes consumed by re-run attempts of jobs that
   later pass, quantifying flakiness cost in dollars.
5. **Critical-path slow jobs** — the jobs dominating wall-clock and spend,
   ranked, so the team knows where optimization pays back most.

Every `Finding` carries a concrete, copy-pasteable fix (e.g. the
`concurrency:` YAML block, the cache key snippet). Correctness of the dollar
math is the product's entire credibility — it is the most heavily tested unit.

## 7. Data flow

1. User installs the GitHub App, picks repos, signs in via GitHub OAuth.
2. Install webhook → create Account/Repos → enqueue backfill.
3. Backfill pulls ~30 days of workflow runs + jobs via Actions API, normalizes,
   stores.
4. Live `workflow_run` / `workflow_job` webhooks keep data current.
5. Analyzer runs over stored data (on backfill completion, then on a schedule
   and on demand) → persists `Finding`s.
6. Dashboard renders: spend-over-time, cost by workflow/job/repo, and a ranked
   "Savings Opportunities" list (each: $ amount + the fix).
7. Stripe gates full findings/detail behind trial → paid; summary teaser is
   visible pre-pay to drive conversion.

## 8. v1 scope

**In:** GitHub App + OAuth install flow; backfill; live ingestion; pricing
model; five analyzer detectors; dashboard (spend trend, cost breakdown, ranked
opportunities with fixes); Stripe trial + subscription + entitlement gate;
public landing page built around the ROI hook; the launch post asset (written
copy for the user's developer audience).

**Deferred (v2+), explicitly out of scope:** auto-PRs that apply fixes;
Slack/email alerts; GitHub Marketplace listing; flaky auto-quarantine; team
seats / RBAC; self-hosted-runner cost modeling; data retention beyond ~90 days;
multi-VCS support.

## 9. Required accounts and secrets (user-provided, high-level)

Going live requires the user to provide / create (setup steps are out of scope
per user decision — only the inventory is listed here):

- A registered **GitHub App** (id, private key, webhook secret, OAuth client
  id/secret), read-only scopes as above.
- A **Stripe** account (secret key, webhook signing secret, one product/price).
- A **Postgres** database URL (managed free tier acceptable).
- A **deploy target** capable of running a Next.js app with a scheduled trigger
  and inbound webhooks.

The build will run fully locally with these supplied via environment variables;
billing can run against Stripe test mode during development.

## 10. Risks

1. **Analyzer correctness = the whole product.** One wrong savings number
   destroys trust permanently. Mitigation: TDD with golden fixtures of real
   `workflow_job` payloads; conservative estimates (under-claim savings).
2. **Cold-start thinness.** Dashboard is weak until backfill completes.
   Mitigation: immediate backfill on install; show progress state.
3. **Platform risk.** GitHub could ship native cost insight. Mitigation: focus,
   price, DX, and the user's audience distribution — none of which GitHub
   optimizes for.
4. **MRR is not guaranteed by shipping.** The launch and the ROI message
   convert, not the code. The launch asset is a first-class deliverable, not an
   afterthought.

## 11. Testing approach

- **TDD on `analyzer/` and `pricing/`** — fixture datasets of real normalized
  run/job data with known expected findings and dollar amounts. These are the
  highest-value tests; failures here mean wrong numbers shown to paying users.
- **Integration test** the webhook → normalize → persist → analyze path with a
  recorded payload.
- UI is intentionally thin; minimal component testing, no heavy E2E in v1.

## 12. Success criteria

- A user can install, see real backfilled data, see at least one credible
  dollar-quantified finding, and complete a Stripe subscription — end to end,
  self-serve, no human in the loop.
- Analyzer dollar math validated against fixtures within a conservative margin.
- A launch asset exists that states a concrete ROI claim the product can back
  up.

Revenue itself is the user's to capture via launch; the product's job is to make
the ROI undeniable and the purchase frictionless.
