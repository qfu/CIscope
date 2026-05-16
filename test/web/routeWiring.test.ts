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
