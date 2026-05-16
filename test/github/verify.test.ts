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
