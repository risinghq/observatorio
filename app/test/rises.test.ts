import { expect, test } from "bun:test";

import { pastRecord, rises } from "../web/src/rising/rises.ts";

const MONTHS = 30;
const flat = (n: number) => Array<number>(MONTHS).fill(n);
/** `n` reports a month, and `later` from the month `at` on. */
const step = (n: number, at: number, later: number) =>
  flat(n).map((count, month) => (month >= at ? later : count));

test("a district is on the rise when it leaves its own past, not when the country does", () => {
  const rows = {
    "150101": flat(1_000_000),
    "130101": step(20, MONTHS - 3, 60),
    "140101": step(20, MONTHS - 4, 60),
    "200101": step(20, MONTHS - 3, 28),
    "250101": step(0, MONTHS - 3, 3),
  };
  // One high month of the three is enough to pass, so a jump counts from its first.
  const found = rises({ rows }, MONTHS);
  expect(found.map((r) => [r.ubigeo, r.reports, r.months])).toEqual([
    ["130101", 180, 3],
    ["140101", 180, 4],
  ]);
  expect(found[0]!.expected).toBeCloseTo(60, 0);

  const everywhere = Object.fromEntries(
    Object.keys(rows).map((ubigeo) => [ubigeo, step(20, MONTHS - 3, 60)]),
  );
  expect(rises({ rows: everywhere }, MONTHS)).toEqual([]);
});

test("the record counts the alerts that were still high three months later", () => {
  const spike = flat(20).map((n, month) =>
    month >= 21 && month < 24 ? 60 : n,
  );
  const rows = {
    "150101": flat(1_000_000),
    "130101": step(20, 24, 60),
    "140101": spike,
  };
  // The last month judged is the 27th: it sees 24 to 26 and then 27 to 29.
  const record = pastRecord({ rows }, MONTHS);
  expect(record.held).toBeGreaterThan(0);
  expect(record.held).toBeLessThan(record.alerts);
  expect(record.othersHeld).toBeLessThan(record.others);
});
