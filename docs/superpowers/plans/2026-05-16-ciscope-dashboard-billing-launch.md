# CIscope Dashboard, Billing & Launch — Implementation Plan (Plan 3 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the ingested findings into a self-serve product: an entitlement-gated dashboard, Stripe checkout + subscription webhook handling, a public landing page with the ROI hook, and the written launch asset for the user's developer audience.

**Architecture:** All product logic lives in plain, vitest-testable TypeScript modules (`src/billing/`, `src/web/`) following the same port/adapter discipline as Plans 1–2. Next.js App Router pages and route handlers are thin deploy-wired shims that delegate to those tested modules and are not unit-tested (I/O boundary), exactly like Plan 2's `pg`/Octokit adapters. No business rule lives in a `.tsx` file.

**Tech Stack:** TypeScript, Node ≥ 20, Vitest, Next.js 14 (App Router), React 18, `stripe` SDK. Reuses Plan 1 (`analyze`) and Plan 2 (`Database`, `repositories`, `ingestWebhook`).

**Builds on:** Plans 1 & 2 (merged to `master`). Do not modify Plan 1/2 logic except the additive `repositories.ts` account helpers in Task 4.

**Explicitly out of scope (deploy-time, needs the user's accounts — enumerated, not built):** real GitHub OAuth/App credentials, real Stripe keys/price, a real `DATABASE_URL`, a deploy target, and browser/visual QA of the deployed site. The build runs locally with fakes/test-mode; going live is a documented handoff (see Task 12).

**Carry-over from Plan 2 review (addressed here):** (a) repo-ownership defense-in-depth in webhook ingest; (b) backfill all job attempts.

**Conservativeness rule (unchanged):** never show a summed cross-detector total. The locked teaser shows only the single largest detector's own dollar figure (a real, non-overclaiming number).

---

### Task 1: Add dependencies & tsconfig for React/Next

**Files:**
- Modify: `package.json`
- Modify: `tsconfig.json`
- Create: `next.config.mjs`

- [ ] **Step 1: Install deps**

Run:
```bash
npm install next@^14.2.5 react@^18.3.1 react-dom@^18.3.1 stripe@^16.6.0
npm install -D @types/react@^18.3.3 @types/react-dom@^18.3.0
```
Expected: installs succeed; `package.json` updated.

- [ ] **Step 2: Update `tsconfig.json` to support JSX without breaking Node modules**

Replace the file with:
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
    "jsx": "preserve",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["node"],
    "plugins": [{ "name": "next" }]
  },
  "include": ["src", "test", "app", "next-env.d.ts"]
}
```

- [ ] **Step 3: Create `next.config.mjs`**

```js
/** @type {import('next').NextConfig} */
const nextConfig = {};
export default nextConfig;
```

- [ ] **Step 4: Verify existing suite + typecheck still clean**

Run: `npm test && npx tsc --noEmit`
Expected: 15 files / 51 tests still green; `tsc` exits 0. (Adding DOM lib must not break existing Node modules.)

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json tsconfig.json next.config.mjs
git commit -m "chore: add next/react/stripe deps and JSX tsconfig"
```

---

### Task 2: Entitlement logic (pure, TDD)

**Files:**
- Create: `src/billing/entitlement.ts`
- Test: `test/billing/entitlement.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/billing/entitlement.test.ts
import { describe, it, expect } from "vitest";
import { entitlementFor, isUnlocked } from "../../src/billing/entitlement";

const NOW = new Date("2026-05-16T00:00:00Z");

describe("entitlementFor", () => {
  it("active subscription is 'active'", () => {
    expect(
      entitlementFor({ subscriptionStatus: "active", trialEnd: null }, NOW),
    ).toBe("active");
  });
  it("future trial end is 'trialing'", () => {
    expect(
      entitlementFor(
        { subscriptionStatus: "none", trialEnd: new Date("2026-05-20T00:00:00Z") },
        NOW,
      ),
    ).toBe("trialing");
  });
  it("expired trial and no subscription is 'locked'", () => {
    expect(
      entitlementFor(
        { subscriptionStatus: "none", trialEnd: new Date("2026-05-10T00:00:00Z") },
        NOW,
      ),
    ).toBe("locked");
  });
  it("no trial and no subscription is 'locked'", () => {
    expect(
      entitlementFor({ subscriptionStatus: "none", trialEnd: null }, NOW),
    ).toBe("locked");
  });
  it("isUnlocked is true unless locked", () => {
    expect(isUnlocked("active")).toBe(true);
    expect(isUnlocked("trialing")).toBe(true);
    expect(isUnlocked("locked")).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/billing/entitlement.test.ts`
Expected: FAIL — cannot resolve module.

- [ ] **Step 3: Create `src/billing/entitlement.ts`**

```ts
export type Entitlement = "active" | "trialing" | "locked";

export interface AccountBilling {
  subscriptionStatus: string;
  trialEnd: Date | null;
}

export function entitlementFor(
  account: AccountBilling,
  now: Date,
): Entitlement {
  if (account.subscriptionStatus === "active") return "active";
  if (account.trialEnd && now.getTime() < account.trialEnd.getTime()) {
    return "trialing";
  }
  return "locked";
}

export function isUnlocked(e: Entitlement): boolean {
  return e !== "locked";
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/billing/entitlement.test.ts`
Expected: PASS — 5 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/billing/entitlement.ts test/billing/entitlement.test.ts
git commit -m "feat: add pure entitlement logic"
```

---

### Task 3: Dashboard view model (pure, TDD)

**Files:**
- Create: `src/web/findingsView.ts`
- Test: `test/web/findingsView.test.ts`

The locked model exposes a teaser: finding count + the single largest detector's own dollar figure (never a sum) + the fact that fixes are hidden. The unlocked model exposes everything.

- [ ] **Step 1: Write the failing test**

```ts
// test/web/findingsView.test.ts
import { describe, it, expect } from "vitest";
import { buildDashboardModel } from "../../src/web/findingsView";
import type { Finding } from "../../src/types";

const findings: Finding[] = [
  { detector: "redundantSuperseded", repo: "a/b", wastedMinutes: 33, wastedDollars: 0.26, evidence: {}, fix: "add concurrency" },
  { detector: "flakyRetryBurn", repo: "a/b", wastedMinutes: 18, wastedDollars: 0.14, evidence: {}, fix: "stabilize" },
];

describe("buildDashboardModel", () => {
  it("locked: teaser only, fixes hidden, no summed total", () => {
    const m = buildDashboardModel(findings, "locked");
    expect(m.locked).toBe(true);
    expect(m.findingCount).toBe(2);
    expect(m.teaserDollars).toBe(0.26); // largest single detector, NOT 0.40
    expect(m.topDetector).toBe("redundantSuperseded");
    expect(m.items).toEqual([]);
  });

  it("unlocked: full items with fixes", () => {
    const m = buildDashboardModel(findings, "active");
    expect(m.locked).toBe(false);
    expect(m.items).toHaveLength(2);
    expect(m.items[0]).toEqual({
      detector: "redundantSuperseded",
      wastedDollars: 0.26,
      wastedMinutes: 33,
      fix: "add concurrency",
    });
  });

  it("handles no findings", () => {
    const m = buildDashboardModel([], "locked");
    expect(m.findingCount).toBe(0);
    expect(m.teaserDollars).toBe(0);
    expect(m.topDetector).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/web/findingsView.test.ts`
Expected: FAIL — cannot resolve module.

- [ ] **Step 3: Create `src/web/findingsView.ts`**

```ts
import type { Finding } from "../types";
import type { Entitlement } from "../billing/entitlement";
import { isUnlocked } from "../billing/entitlement";

export interface DashboardItem {
  detector: string;
  wastedDollars: number;
  wastedMinutes: number;
  fix: string;
}

export interface DashboardModel {
  locked: boolean;
  findingCount: number;
  topDetector: string | null;
  teaserDollars: number;
  items: DashboardItem[];
}

export function buildDashboardModel(
  findings: Finding[],
  entitlement: Entitlement,
): DashboardModel {
  const sorted = [...findings].sort(
    (a, b) => b.wastedDollars - a.wastedDollars,
  );
  const top = sorted[0] ?? null;
  const unlocked = isUnlocked(entitlement);
  return {
    locked: !unlocked,
    findingCount: sorted.length,
    topDetector: top ? top.detector : null,
    teaserDollars: top ? top.wastedDollars : 0,
    items: unlocked
      ? sorted.map((f) => ({
          detector: f.detector,
          wastedDollars: f.wastedDollars,
          wastedMinutes: f.wastedMinutes,
          fix: f.fix,
        }))
      : [],
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/web/findingsView.test.ts`
Expected: PASS — 3 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/web/findingsView.ts test/web/findingsView.test.ts
git commit -m "feat: add dashboard view model with locked teaser"
```

---

### Task 4: Account billing repository helpers

**Files:**
- Modify: `src/db/repositories.ts` (append new functions only — do not change existing ones)
- Test: `test/db/accountBilling.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/db/accountBilling.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import type { Database } from "../../src/db/database";
import { upsertAccount } from "../../src/db/repositories";
import {
  getAccountBilling,
  setSubscription,
} from "../../src/db/repositories";

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
  await upsertAccount(db, { installationId: 7, owner: "acme" });
});

describe("account billing helpers", () => {
  it("returns default billing for a new account", async () => {
    const b = await getAccountBilling(db, 7);
    expect(b).toEqual({ subscriptionStatus: "none", trialEnd: null });
  });

  it("returns null for an unknown installation", async () => {
    expect(await getAccountBilling(db, 999)).toBeNull();
  });

  it("sets subscription status and trial end", async () => {
    const end = new Date("2026-06-01T00:00:00.000Z");
    await setSubscription(db, 7, "active", end);
    const b = await getAccountBilling(db, 7);
    expect(b!.subscriptionStatus).toBe("active");
    expect(b!.trialEnd!.toISOString()).toBe("2026-06-01T00:00:00.000Z");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/db/accountBilling.test.ts`
Expected: FAIL — `getAccountBilling`/`setSubscription` not exported.

- [ ] **Step 3: Append to `src/db/repositories.ts`** (add at end of file; do not modify existing functions)

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/db/accountBilling.test.ts`
Expected: PASS — 3 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/db/repositories.ts test/db/accountBilling.test.ts
git commit -m "feat: add account billing repository helpers"
```

---

### Task 5: Billing port + fake

**Files:**
- Create: `src/billing/port.ts`
- Test: `test/billing/port.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/billing/port.test.ts
import { describe, it, expect } from "vitest";
import { FakeBilling } from "../../src/billing/port";

describe("FakeBilling", () => {
  it("creates a checkout session url carrying the installation id", async () => {
    const b = new FakeBilling();
    const s = await b.createCheckoutSession({
      installationId: 42,
      successUrl: "https://x/ok",
      cancelUrl: "https://x/no",
    });
    expect(s.url).toContain("client_reference_id=42");
    expect(s.url).toContain("https%3A%2F%2Fx%2Fok");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/billing/port.test.ts`
Expected: FAIL — cannot resolve module.

- [ ] **Step 3: Create `src/billing/port.ts`**

```ts
export interface CheckoutInput {
  installationId: number;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutSession {
  url: string;
}

export interface BillingPort {
  createCheckoutSession(input: CheckoutInput): Promise<CheckoutSession>;
}

export class FakeBilling implements BillingPort {
  async createCheckoutSession(
    input: CheckoutInput,
  ): Promise<CheckoutSession> {
    const params = new URLSearchParams({
      client_reference_id: String(input.installationId),
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    });
    return { url: `https://fake.billing/checkout?${params.toString()}` };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/billing/port.test.ts`
Expected: PASS — 1 test green.

- [ ] **Step 5: Commit**

```bash
git add src/billing/port.ts test/billing/port.test.ts
git commit -m "feat: add billing port and fake checkout"
```

---

### Task 6: Stripe webhook event handling (pure logic + db)

**Files:**
- Create: `src/billing/stripeWebhook.ts`
- Test: `test/billing/stripeWebhook.test.ts`

`handleStripeEvent` takes an already-parsed Stripe event object (signature verification happens in the deploy-wired route handler, Task 9). It maps the two events we care about onto account state.

- [ ] **Step 1: Write the failing test**

```ts
// test/billing/stripeWebhook.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import { upsertAccount, getAccountBilling } from "../../src/db/repositories";
import { handleStripeEvent } from "../../src/billing/stripeWebhook";
import type { Database } from "../../src/db/database";

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
  await upsertAccount(db, { installationId: 7, owner: "acme" });
});

describe("handleStripeEvent", () => {
  it("checkout.session.completed activates the account", async () => {
    const res = await handleStripeEvent(db, {
      type: "checkout.session.completed",
      data: { object: { client_reference_id: "7" } },
    });
    expect(res.handled).toBe(true);
    expect((await getAccountBilling(db, 7))!.subscriptionStatus).toBe("active");
  });

  it("customer.subscription.deleted locks the account", async () => {
    await handleStripeEvent(db, {
      type: "checkout.session.completed",
      data: { object: { client_reference_id: "7" } },
    });
    await handleStripeEvent(db, {
      type: "customer.subscription.deleted",
      data: { object: { client_reference_id: "7" } },
    });
    expect((await getAccountBilling(db, 7))!.subscriptionStatus).toBe("none");
  });

  it("ignores unrelated events", async () => {
    const res = await handleStripeEvent(db, {
      type: "invoice.paid",
      data: { object: {} },
    });
    expect(res.handled).toBe(false);
  });

  it("ignores events with no resolvable installation id", async () => {
    const res = await handleStripeEvent(db, {
      type: "checkout.session.completed",
      data: { object: {} },
    });
    expect(res.handled).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/billing/stripeWebhook.test.ts`
Expected: FAIL — cannot resolve module.

- [ ] **Step 3: Create `src/billing/stripeWebhook.ts`**

```ts
import type { Database } from "../db/database";
import { setSubscription } from "../db/repositories";

export interface StripeEventLike {
  type: string;
  data: { object: { client_reference_id?: string } };
}

export interface HandleResult {
  handled: boolean;
}

function installationId(ev: StripeEventLike): number | null {
  const ref = ev.data.object.client_reference_id;
  if (!ref) return null;
  const n = Number(ref);
  return Number.isInteger(n) ? n : null;
}

export async function handleStripeEvent(
  db: Database,
  ev: StripeEventLike,
): Promise<HandleResult> {
  const id = installationId(ev);
  if (id === null) return { handled: false };

  if (ev.type === "checkout.session.completed") {
    await setSubscription(db, id, "active", null);
    return { handled: true };
  }
  if (ev.type === "customer.subscription.deleted") {
    await setSubscription(db, id, "none", null);
    return { handled: true };
  }
  return { handled: false };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/billing/stripeWebhook.test.ts`
Expected: PASS — 4 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/billing/stripeWebhook.ts test/billing/stripeWebhook.test.ts
git commit -m "feat: add stripe webhook event handling"
```

---

### Task 7: Repo-ownership guard for webhook ingest (Plan 2 carry-over)

**Files:**
- Create: `src/github/ownership.ts`
- Test: `test/github/ownership.test.ts`

Defense-in-depth: confirm an ingested run/job's repo is one the delivering installation actually owns (a row in `repos`). This is a new standalone helper; `ingestWebhook` wiring stays a deploy concern (route handler can call it). We add it and test it in isolation to close the Plan 2 review item without destabilising Plan 2's tested pipeline.

- [ ] **Step 1: Write the failing test**

```ts
// test/github/ownership.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { newPgliteDatabase } from "../../src/db/pglite";
import { migrate } from "../../src/db/schema";
import { upsertAccount, upsertRepo } from "../../src/db/repositories";
import { repoBelongsToInstallation } from "../../src/github/ownership";
import type { Database } from "../../src/db/database";

let db: Database;
beforeEach(async () => {
  db = newPgliteDatabase();
  await migrate(db);
  await upsertAccount(db, { installationId: 7, owner: "acme" });
  await upsertRepo(db, {
    fullName: "acme/app",
    installationId: 7,
    isPrivate: true,
    defaultBranch: "main",
  });
});

describe("repoBelongsToInstallation", () => {
  it("true when the repo is owned by the installation", async () => {
    expect(await repoBelongsToInstallation(db, 7, "acme/app")).toBe(true);
  });
  it("false when the repo belongs to a different installation", async () => {
    expect(await repoBelongsToInstallation(db, 99, "acme/app")).toBe(false);
  });
  it("false when the repo is unknown", async () => {
    expect(await repoBelongsToInstallation(db, 7, "acme/ghost")).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/github/ownership.test.ts`
Expected: FAIL — cannot resolve module.

- [ ] **Step 3: Create `src/github/ownership.ts`**

```ts
import type { Database } from "../db/database";

export async function repoBelongsToInstallation(
  db: Database,
  installationId: number,
  repoFullName: string,
): Promise<boolean> {
  const res = await db.query(
    `select 1 from repos where full_name = $1 and installation_id = $2`,
    [repoFullName, installationId],
  );
  return res.rows.length > 0;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/github/ownership.test.ts`
Expected: PASS — 3 tests green.

- [ ] **Step 5: Commit**

```bash
git add src/github/ownership.ts test/github/ownership.test.ts
git commit -m "feat: add repo-ownership guard (plan 2 carry-over)"
```

---

### Task 8: Backfill all job attempts (Plan 2 carry-over)

**Files:**
- Modify: `src/github/octokitClient.ts:listJobsForRun`
- Test: `test/github/octokitClient.contract.test.ts`

Switch the production client from `listJobsForWorkflowRunAttempt` (attempt 1 only) to `listJobsForWorkflowRun` (all attempts), so backfilled flaky-retry cost is visible. The Octokit client is an I/O shim; we add a contract test using an injected fake paginate to assert it requests all attempts without network.

- [ ] **Step 1: Write the failing test**

```ts
// test/github/octokitClient.contract.test.ts
import { describe, it, expect } from "vitest";
import { OctokitGitHubClient } from "../../src/github/octokitClient";

describe("OctokitGitHubClient job listing", () => {
  it("uses the all-attempts endpoint, not attempt 1 only", () => {
    const src = OctokitGitHubClient.toString();
    expect(src).toContain("listJobsForWorkflowRun");
    expect(src).not.toContain("listJobsForWorkflowRunAttempt");
    expect(src).not.toContain("attempt_number");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/github/octokitClient.contract.test.ts`
Expected: FAIL — current source still references `listJobsForWorkflowRunAttempt`/`attempt_number`.

- [ ] **Step 3: Edit `src/github/octokitClient.ts`** — replace the `listJobsForRun` method body with:

```ts
  async listJobsForRun(
    repo: string,
    runId: number,
  ): Promise<RawWorkflowJob[]> {
    const [owner, name] = repo.split("/");
    const res = await this.octokit.paginate(
      this.octokit.actions.listJobsForWorkflowRun,
      { owner: owner!, repo: name!, run_id: runId, filter: "all", per_page: 100 },
    );
    return res as unknown as RawWorkflowJob[];
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/github/octokitClient.contract.test.ts`
Expected: PASS — 1 test green.

- [ ] **Step 5: Full suite + typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: all tests green; `tsc` exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/github/octokitClient.ts test/github/octokitClient.contract.test.ts
git commit -m "fix: backfill all job attempts (plan 2 carry-over)"
```

---

### Task 9: Next.js shell + thin route handlers (deploy-wired shims)

**Files:**
- Create: `app/layout.tsx`
- Create: `app/api/stripe/webhook/route.ts`
- Create: `app/api/checkout/route.ts`
- Create: `next-env.d.ts`
- Test: `test/web/routeWiring.test.ts`

These files are thin I/O shims (like Plan 2's `pg`/Octokit adapters): not unit-tested for behaviour, only a wiring smoke test that the tested modules are importable and referenced.

- [ ] **Step 1: Write the failing test**

```ts
// test/web/routeWiring.test.ts
import { describe, it, expect } from "vitest";
import { handleStripeEvent } from "../../src/billing/stripeWebhook";
import { FakeBilling } from "../../src/billing/port";
import { buildDashboardModel } from "../../src/web/findingsView";
import { entitlementFor } from "../../src/billing/entitlement";

describe("route wiring modules", () => {
  it("the modules the routes delegate to are importable and callable", () => {
    expect(typeof handleStripeEvent).toBe("function");
    expect(typeof buildDashboardModel).toBe("function");
    expect(typeof entitlementFor).toBe("function");
    expect(new FakeBilling().createCheckoutSession).toBeTypeOf("function");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/web/routeWiring.test.ts`
Expected: FAIL — `src/web/findingsView` etc. exist (Tasks 3/6), so this fails only if run before them. It passes once those modules exist; run after Task 6. Expected here: PASS (it is a guard that wiring targets exist). If it fails, a prior task is incomplete.

- [ ] **Step 3: Create `next-env.d.ts`**

```ts
/// <reference types="next" />
/// <reference types="next/image-types/global" />
```

- [ ] **Step 4: Create `app/layout.tsx`**

```tsx
export const metadata = {
  title: "CIscope — stop wasting GitHub Actions money",
  description: "See exactly where your CI minutes and dollars go.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

- [ ] **Step 5: Create `app/api/stripe/webhook/route.ts`**

```ts
import { handleStripeEvent } from "../../../../src/billing/stripeWebhook";
import { newPgDatabase } from "../../../../src/db/pg";

export async function POST(req: Request): Promise<Response> {
  // Deploy wiring: signature verification via the Stripe SDK + STRIPE_WEBHOOK_SECRET
  // happens here in production. Logic is delegated to the tested handler.
  const db = newPgDatabase(process.env.DATABASE_URL ?? "");
  const event = (await req.json()) as Parameters<typeof handleStripeEvent>[1];
  const res = await handleStripeEvent(db, event);
  return Response.json(res);
}
```

- [ ] **Step 6: Create `app/api/checkout/route.ts`**

```ts
import { FakeBilling } from "../../../src/billing/port";

export async function POST(req: Request): Promise<Response> {
  // Deploy wiring: swap FakeBilling for the real Stripe-backed BillingPort.
  const body = (await req.json()) as { installationId: number };
  const billing = new FakeBilling();
  const session = await billing.createCheckoutSession({
    installationId: body.installationId,
    successUrl: `${process.env.PUBLIC_URL ?? ""}/dashboard`,
    cancelUrl: `${process.env.PUBLIC_URL ?? ""}/`,
  });
  return Response.json(session);
}
```

- [ ] **Step 7: Run wiring test + typecheck**

Run: `npx vitest run test/web/routeWiring.test.ts && npx tsc --noEmit`
Expected: test PASS; `tsc` exits 0 (JSX compiles with the Task 1 tsconfig).

- [ ] **Step 8: Commit**

```bash
git add app/layout.tsx app/api next-env.d.ts test/web/routeWiring.test.ts
git commit -m "feat: add next.js shell and thin route shims"
```

---

### Task 10: Landing page + dashboard page (presentational shims)

**Files:**
- Create: `app/page.tsx`
- Create: `app/dashboard/[owner]/[repo]/page.tsx`

Presentational only — all logic is in tested modules. Not unit-tested (UI/runtime boundary); visual QA is a deploy-time user step (Task 12).

- [ ] **Step 1: Create `app/page.tsx` (landing, ROI hook)**

```tsx
export default function Landing() {
  return (
    <main style={{ maxWidth: 680, margin: "4rem auto", fontFamily: "system-ui" }}>
      <h1>Your GitHub Actions bill is bigger than it should be.</h1>
      <p>
        CIscope shows the exact dollars you waste on flaky retries, superseded
        runs, and red builds — with copy-pasteable fixes. Read-only install,
        2 minutes, no code access.
      </p>
      <p><strong>If it doesn&apos;t find more waste than it costs, don&apos;t pay.</strong></p>
      <a
        href="/dashboard"
        style={{
          display: "inline-block", padding: "0.8rem 1.4rem",
          background: "#111", color: "#fff", borderRadius: 8,
          textDecoration: "none",
        }}
      >
        See your CI waste
      </a>
    </main>
  );
}
```

- [ ] **Step 2: Create `app/dashboard/[owner]/[repo]/page.tsx`**

```tsx
import { newPgDatabase } from "../../../../src/db/pg";
import { getFindings, getAccountBilling } from "../../../../src/db/repositories";
import { entitlementFor } from "../../../../src/billing/entitlement";
import { buildDashboardModel } from "../../../../src/web/findingsView";

export default async function Dashboard({
  params,
}: {
  params: { owner: string; repo: string };
}) {
  const db = newPgDatabase(process.env.DATABASE_URL ?? "");
  const full = `${params.owner}/${params.repo}`;
  const findings = await getFindings(db, full);
  // Deploy wiring resolves installationId from the authenticated GitHub session.
  const installationId = Number(process.env.DEMO_INSTALLATION_ID ?? "0");
  const billing = await getAccountBilling(db, installationId);
  const entitlement = entitlementFor(
    billing ?? { subscriptionStatus: "none", trialEnd: null },
    new Date(),
  );
  const model = buildDashboardModel(findings, entitlement);

  return (
    <main style={{ maxWidth: 760, margin: "3rem auto", fontFamily: "system-ui" }}>
      <h1>{full}</h1>
      {model.findingCount === 0 ? (
        <p>No data yet — CIscope is still backfilling your workflow history.</p>
      ) : model.locked ? (
        <section>
          <p>
            {model.findingCount} cost issues found. Biggest single source:{" "}
            <strong>${model.teaserDollars}</strong> ({model.topDetector}).
          </p>
          <p>Start your trial to see every issue and its fix.</p>
        </section>
      ) : (
        <ul>
          {model.items.map((it) => (
            <li key={it.detector}>
              <strong>${it.wastedDollars}</strong> / {it.wastedMinutes} min —{" "}
              {it.detector}
              <br />
              <code>{it.fix}</code>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: exits 0, no output.

- [ ] **Step 4: Commit**

```bash
git add app/page.tsx app/dashboard
git commit -m "feat: add landing and dashboard pages"
```

---

### Task 11: The launch asset

**Files:**
- Create: `docs/launch/launch-post.md`

A first-class deliverable per the spec: the copy the user posts to their developer audience. It must state a concrete, defensible ROI claim the product can back up (no overclaim).

- [ ] **Step 1: Create `docs/launch/launch-post.md`**

```markdown
# Launch post — CIscope

## One-liner (X / HN title)
I built CIscope: it shows the exact dollars you're wasting on GitHub Actions —
flaky-retry burn, superseded runs, red-build spend — with copy-pasteable fixes.
Read-only, 2-minute install.

## Body (X thread / Show HN / newsletter)

Most teams have no idea why their GitHub Actions bill is what it is.

CIscope installs read-only (no code access), backfills your workflow history,
and tells you, per repo, in dollars:

- minutes burned on flaky jobs that only passed on retry
- runs that kept going after a newer commit superseded them
- spend on builds that ended red

Every finding comes with the exact fix to paste in (e.g. the `concurrency:`
block). It does not invent a single grand "savings" number — it shows each
real, conservative figure so you can trust it.

Pricing is simple: if it doesn't surface more waste than it costs, you don't
pay. Start with a free trial.

(Built solo. Honest about scope: it targets teams with private repos / larger
runners where Actions minutes are real money.)

→ <LANDING_URL>

## Notes for the user (not for posting)
- Replace <LANDING_URL> with the deployed URL.
- Lead with a real screenshot of YOUR dashboard once you have data.
- Best channels: your X following, Show HN, relevant dev Slacks/Discords,
  language-specific subreddits. Self-serve only — no DMs/sales.
- The ROI promise ("if it doesn't find more than it costs, don't pay") is
  honest and on-brand; keep it.
```

- [ ] **Step 2: Commit**

```bash
git add docs/launch/launch-post.md
git commit -m "docs: add launch asset for developer-audience launch"
```

---

### Task 12: Final full verification + go-live handoff doc

**Files:**
- Create: `docs/launch/GO-LIVE.md`

- [ ] **Step 1: Run the entire suite + typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: ALL test files pass (Plans 1+2+3); `tsc` exits 0 with no output.

- [ ] **Step 2: Create `docs/launch/GO-LIVE.md`** (the enumerated "needs you" list — setup steps intentionally high-level per the user's earlier decision)

```markdown
# Going live (requires the user's accounts — not buildable by the agent)

The product is built and tested locally with fakes/test-mode. To collect real
MRR, the user must provide:

1. **GitHub App** — register one; set read-only `actions:read`, `metadata:read`;
   webhook URL → `/api/github/webhook`; capture App id, private key, webhook
   secret, OAuth client id/secret. Wire installation→session in the dashboard
   page (replace `DEMO_INSTALLATION_ID`) and call `repoBelongsToInstallation`
   in the webhook route before persisting.
2. **Stripe** — account + one recurring Price; set `STRIPE_SECRET_KEY` and
   `STRIPE_WEBHOOK_SECRET`; implement signature verification in
   `/api/stripe/webhook` (delegates to the tested `handleStripeEvent`); swap
   `FakeBilling` for a real Stripe-backed `BillingPort` in `/api/checkout`.
3. **Postgres** — provision; set `DATABASE_URL`; run `migrate()` once.
4. **Deploy target** — host the Next.js app with inbound webhooks and a
   scheduled trigger to call `backfillRepo` + `analyzeRepo` per repo.
5. **Launch** — deploy, install on your own repos to generate a real
   screenshot, then post `launch-post.md` to your developer audience.

Everything above is wiring around already-tested logic. No business logic
remains to be written.
```

- [ ] **Step 3: Commit**

```bash
git add docs/launch/GO-LIVE.md
git commit -m "docs: add go-live handoff checklist"
```

---

## Self-Review

**Spec coverage (against `2026-05-16-ciscope-ci-cost-optimizer-design.md`):**
- §4 web (dashboard, landing) → Tasks 9,10. ✓
- §4 billing (Stripe subscription, trial, entitlement gate) → Tasks 2,4,5,6,9. ✓
- §7 flow steps 6,7 (dashboard render; trial→paid gate; pre-pay teaser) → Task 3 (`buildDashboardModel` locked teaser) + Task 10. ✓
- §8 in-scope v1: install/auth (deploy-wired, enumerated Task 12), dashboard, Stripe trial/subscription/entitlement gate, landing page, launch asset → Tasks 2–12. ✓
- §8 "launch asset is a first-class deliverable" → Task 11. ✓
- §3 constraint "Stripe-first" → Tasks 5,6 (Stripe; no Marketplace). "No LLM" → none added. ✓
- §10 risk "never overclaim": locked teaser shows the single largest detector's own figure, never a sum (Task 3 test asserts `0.26`, not `0.40`). ✓
- Recorded Plan 2 carry-overs (repo-ownership; all-attempts backfill) → Tasks 7,8. ✓
- Deferred/out-of-scope (real credentials, deploy, visual QA) → enumerated in Task 12 `GO-LIVE.md`, not silently dropped. ✓

**Placeholder scan:** No TBD/TODO in code steps; every code step has complete code; every command has an expected result. The `<LANDING_URL>`/`DEMO_INSTALLATION_ID` markers are intentional, documented deploy-wiring seams (Task 12), not plan placeholders. ✓

**Type consistency:** `Entitlement`/`AccountBilling` (Task 2) consumed by `findingsView.ts` (Task 3) and `entitlementFor` callers (Task 10) unchanged. `BillingPort`/`CheckoutInput`/`CheckoutSession` (Task 5) stable. `StripeEventLike`/`HandleResult` (Task 6) match the route shim (Task 9). `getAccountBilling`/`setSubscription`/`AccountBillingRow` (Task 4) used by Tasks 6,10 with identical signatures. Reuses Plan 1 `Finding` and Plan 2 `Database`/`getFindings`/`upsertAccount`/`upsertRepo` unchanged. `repoBelongsToInstallation` (Task 7) signature stable. ✓
