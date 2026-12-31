import { describe, expect, it } from "vitest";

/**
 * A green test from commit one. A test suite with zero tests gets deleted;
 * a suite with one passing test makes CI meaningful immediately.
 * Replace this with a real test as soon as there is behavior to check.
 */
describe("smoke", () => {
	it("runs the test harness", () => {
		expect(1 + 1).toBe(2);
	});
});
