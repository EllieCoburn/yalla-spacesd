// TEMPORARY: proves CI fails on a failing test. Delete with its branch.
import { it, expect } from "vitest";
it("fails on purpose to check CI", () => {
  expect(1).toBe(2);
});
