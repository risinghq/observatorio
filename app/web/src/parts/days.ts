const DAY_MS = 86_400_000;

/** The days a day line covers: a month back, and the last day of any care. */
const BACK = 30;
const SPAN = 45;

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

const dayAfter = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** Where a day begins on the line, as a share of its width. */
export function shareOf(today: string, day: string): number {
  const at = (daysBetween(today, day) + BACK) / SPAN;
  return Math.min(Math.max(at, 0), 1);
}

/** The Mondays of the line, to rule it by weeks. */
export function mondays(today: string): string[] {
  const days = Array.from({ length: SPAN }, (_, at) =>
    dayAfter(today, at - BACK),
  );
  return days.filter((day) => new Date(day).getUTCDay() === 1);
}
