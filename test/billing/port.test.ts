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
