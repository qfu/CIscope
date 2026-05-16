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
