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

  it("rejects a negative/non-digit client_reference_id", async () => {
    const res = await handleStripeEvent(db, {
      type: "checkout.session.completed",
      data: { object: { client_reference_id: "-1" } },
    });
    expect(res.handled).toBe(false);
  });

  it("does not throw on an event missing data.object", async () => {
    const res = await handleStripeEvent(db, {
      type: "checkout.session.completed",
      data: {},
    });
    expect(res.handled).toBe(false);
  });
});
