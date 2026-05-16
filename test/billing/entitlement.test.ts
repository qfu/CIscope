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
