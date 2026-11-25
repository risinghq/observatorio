import { expect, test } from "bun:test";

import {
  breaks,
  districtFigures,
  nationalByMonth,
  nationalFigures,
  periods,
  type Population,
} from "../web/src/map/data.ts";

const MONTHS = [
  ...Array.from(
    { length: 12 },
    (_, i) => `2025-${String(i + 1).padStart(2, "0")}`,
  ),
  "2026-01",
  "2026-02",
  "2026-03",
];

const POP: Population = {
  years: [2025, 2026],
  rows: { "150101": [200_000, 250_000], "150102": [1_000, null] },
};

test("periods offer the last twelve months, then each year with partial years named", () => {
  const [last, partial, whole] = periods(MONTHS);
  expect(last).toEqual({
    label: "Últimos 12 meses (abr 2025 – mar 2026)",
    from: 3,
    to: 14,
  });
  expect(partial).toEqual({ label: "2026 (ene–mar)", from: 12, to: 14 });
  expect(whole).toEqual({ label: "2025", from: 0, to: 11 });
});

test("rates use the period's last year, fall back to an earlier year, and drop small counts", () => {
  const counts = {
    rows: {
      "150101": [...Array(12).fill(0), 10, 20, 20],
      "150102": [...Array(12).fill(0), 1, 1, 2],
      "150103": [...Array(12).fill(0), 9, 0, 0],
    },
  };
  const figures = districtFigures(counts, POP, MONTHS, periods(MONTHS)[1]!);
  expect(figures.get("150101")).toEqual({ reports: 50, rate: 20 });
  expect(figures.get("150102")).toEqual({ reports: 4, rate: null });
  expect(figures.get("150103")).toEqual({ reports: 9, rate: null });

  const national = nationalFigures(figures, POP, MONTHS, periods(MONTHS)[1]!);
  expect(national.reports).toBe(63);
  expect(national.rate).toBeCloseTo((63 / 251_000) * 100_000);
});

test("the national series sums every district per month, short rows as zero", () => {
  const counts = { rows: { "150101": [1, 2, 3], "150102": [10, 20] } };
  expect(nationalByMonth(counts, 3)).toEqual([11, 22, 3]);
});

test("breaks cut positive values into distinct quantiles", () => {
  expect(breaks([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5)).toEqual([
    3, 5, 7, 9,
  ]);
  expect(breaks([1, 1, 1, 1, 2], 5)).toEqual([2]);
  expect(breaks([0, 0])).toEqual([]);
});
