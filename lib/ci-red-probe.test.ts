import { describe, expect, it } from "vitest";

// Temporary probe: this test must fail so CI turns red.
describe("CI branch protection probe", () => {
  it("fails on purpose", () => {
    expect(1).toBe(2);
  });
});
