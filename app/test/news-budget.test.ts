import { expect, test } from "bun:test";

import { Budget } from "../src/news/budget.ts";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 0, 10);
const usage = (fiveHour: number, week: number, weekEnds: number) => ({
  fiveHour: { used: fiveHour, resets: NOW + 2 * HOUR },
  week: { used: week, resets: NOW + weekEnds * HOUR },
});

test("work goes to the emptier account, then to the one still free", () => {
  const budget = new Budget(["a", "b"]);
  budget.report("a", usage(0.1, 0.5, 72));
  budget.report("b", usage(0.1, 0.2, 72));
  expect(budget.pick(NOW)).toBe("b");
  budget.report("b", usage(0.8, 0.2, 72));
  expect(budget.pick(NOW)).toBe("a");
  budget.refused("a", NOW);
  expect(budget.pick(NOW)).toBeNull();
  expect(budget.nextFree(NOW)).toBe(NOW + HOUR / 2);
  expect(budget.pick(NOW + HOUR / 2)).toBe("a");
  expect(budget.pick(NOW + 2 * HOUR)).toBe("b");
});

test("a refused account works again once its five hours reset", () => {
  const budget = new Budget(["a"]);
  budget.report("a", usage(1.01, 0.5, 72), NOW);
  const late = NOW + 2 * HOUR - 60_000;
  budget.refused("a", late);
  expect(budget.nextFree(late)).toBe(NOW + 2 * HOUR);
  // A refusal right after the reset names no time, so the full rest applies.
  budget.refused("a", NOW + 2 * HOUR);
  expect(budget.pick(NOW + 2 * HOUR)).toBeNull();
});

test("a week keeps a reserve until its last day", () => {
  const budget = new Budget(["a"]);
  budget.report("a", usage(0, 0.85, 72));
  expect(budget.pick(NOW)).toBeNull();
  expect(budget.nextFree(NOW)).toBe(NOW + 48 * HOUR);
  expect(budget.pick(NOW + 48 * HOUR)).toBe("a");
  budget.report("a", usage(0, 0.95, 20));
  expect(budget.nextFree(NOW)).toBe(NOW + 20 * HOUR);
});

test("an account with no reserve goes first, until its five hours are spent", () => {
  const budget = new Budget(["a", "b"], ["b"]);
  budget.report("a", usage(0.1, 0.1, 72), NOW);
  budget.report("b", usage(0.9, 0.9, 72), NOW);
  expect(budget.pick(NOW)).toBe("b");
  budget.report("b", usage(1, 0.9, 72), NOW);
  expect(budget.pick(NOW)).toBe("a");
  expect(budget.pick(NOW + 2 * HOUR)).toBe("b");
});

test("an account with no reserve spends its week and is then retried", () => {
  const budget = new Budget(["a"], ["a"]);
  budget.report("a", usage(0, 0.99, 72), NOW);
  expect(budget.pick(NOW)).toBe("a");
  budget.report("a", usage(0, 1, 72), NOW);
  expect(budget.pick(NOW)).toBeNull();
  expect(budget.pick(NOW + HOUR / 2)).toBe("a");
});

test("accounts that report no quota take turns", () => {
  const budget = new Budget(["a", "b"]);
  const picks = [1, 2, 3, 4].map(() => budget.pick(NOW));
  expect(picks).toEqual(["a", "b", "a", "b"]);
});
