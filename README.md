# CIscope

**See exactly where your GitHub Actions minutes and money go — with copy‑pasteable fixes.**

CIscope is a read‑only GitHub App that ingests a team's GitHub Actions run
history and reports, per repo, the dollars wasted on flaky‑retry burn,
superseded runs, and red builds. Every finding ships with the concrete fix to
apply. It is built to be honest: it never invents a single inflated "savings"
number — each figure is one detector's own, conservatively rounded amount.

> If it doesn't surface more waste than it costs, you don't pay.

## Status

The product is **built, tested, and reviewed**, but **not yet deployed** —
going live requires GitHub App / Stripe / hosting credentials (see
[`docs/launch/GO-LIVE.md`](docs/launch/GO-LIVE.md)). It is not collecting
revenue yet; that step is a deploy + launch, not more code.

- 74 tests across 23 files, all green; `tsc --noEmit` clean.
- No LLM anywhere — pure deterministic analytics (high margin, near‑zero op cost).
- Targets teams on **private repos / larger runners**, where Actions minutes
  are real billed money. Public‑repo OSS gets time insight but isn't the
  paying segment, and the product is honest about that.

## How it works

Three layers, each behind narrow typed interfaces so the whole system is
testable locally with **no external services and no credentials** (an
in‑process Postgres via PGlite + recorded fixtures):

1. **Analyzer core** (`src/analyzer`, `src/pricing`) — pure functions. Maps
   GitHub Actions billing (ceil‑to‑minute, per‑OS rates, runner multiplier)
   and runs independent detectors over normalized run/job data.
2. **Ingestion & persistence** (`src/github`, `src/db`, `src/pipeline.ts`) —
   HMAC‑verifies webhooks, normalizes payloads, persists to Postgres, runs the
   analyzer over stored data, stores findings. API‑backed backfill included.
3. **Dashboard, billing & launch** (`src/billing`, `src/web`, `app/`) —
   entitlement‑gated dashboard model, Stripe checkout + subscription webhook
   handling, landing page. Next.js pages/routes are thin deploy‑wired shims;
   all logic lives in the tested modules.

### What it detects (conservative by design)

| Detector | What it quantifies |
|---|---|
| `flakyRetryBurn` | Minutes/$ on failed attempts that only passed on retry |
| `redundantSuperseded` | Spend on branch runs not auto‑cancelled by a newer push |
| `failedRunBurn` | Spend on runs that ended red |
| `criticalPathSlow` | Cost attribution only — ranks the priciest jobs ($0 waste claimed) |

The locked (pre‑pay) view shows only the single largest detector's own figure
— never a cross‑detector sum — so the headline number can never exceed the
real bill.

## Develop locally

Requires Node ≥ 20.

```bash
npm install
npm test            # vitest: 74 tests, no external services needed
npx tsc --noEmit    # strict typecheck
```

Run the analyzer CLI against a sample dataset:

```bash
npx tsx src/cli.ts test/fixtures/sample.json
```

## Project layout

```
src/analyzer/   pure detectors + aggregator
src/pricing/    GitHub Actions billing math (isolated, table-driven)
src/github/     webhook verify, normalize, client, backfill, ownership guard
src/db/         Database port, schema, PGlite (dev/test) + pg (prod) adapters
src/billing/    entitlement, billing port, Stripe webhook handling
src/web/        dashboard view model
app/            Next.js shell + thin deploy-wired route/page shims
docs/superpowers/specs/   the product design spec
docs/superpowers/plans/   the three implementation plans
docs/launch/    launch post + GO-LIVE checklist
```

## Going live

All remaining work is wiring around already‑tested logic. The exact checklist
— GitHub App, Stripe, Postgres, deploy target, and the audience launch — is in
[`docs/launch/GO-LIVE.md`](docs/launch/GO-LIVE.md). The launch copy is in
[`docs/launch/launch-post.md`](docs/launch/launch-post.md).

## Notes

- No secrets are tracked; all credentials are env‑var references only.
- `CIscope` is a working name; rename is cheap until first launch/publish.
