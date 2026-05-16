// test/util.test.ts
import { describe, it, expect } from "vitest";
import { groupBy, sumBy } from "../src/analyzer/util";

describe("util", () => {
  it("groups items by key", () => {
    const g = groupBy([1, 2, 3, 4], (n) => (n % 2 === 0 ? "even" : "odd"));
    expect(g.get("even")).toEqual([2, 4]);
    expect(g.get("odd")).toEqual([1, 3]);
  });

  it("sums by accessor", () => {
    expect(sumBy([{ v: 2 }, { v: 3 }], (x) => x.v)).toBe(5);
  });

  it("sums empty array to zero", () => {
    expect(sumBy([] as { v: number }[], (x) => x.v)).toBe(0);
  });
});
