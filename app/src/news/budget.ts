import { basename } from "node:path";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** How full an account's quota windows are, from 0 to 1. Times are in ms. */
export type Usage = Record<
  "fiveHour" | "week",
  { used: number; resets: number }
>;

const FIVE_HOUR_CEILING = 0.8;
const WEEK_CEILING = 0.8;
/** What is left of a week is lost at its reset, so the last day may spend it. */
const LAST_DAY_CEILING = 0.95;
/** After a refusal that names no reset: a lost login or an overloaded API. */
const REST = 30 * MINUTE;

/** Shares calls between accounts and stops each one before it is spent. */
export class Budget {
  /** The one picked last is last. */
  readonly accounts: string[];
  private readonly usage = new Map<string, Usage>();
  private readonly resting = new Map<string, number>();

  /**
   * An account in `wholeWeek` goes first and keeps no reserve. Its week may
   * also be reset by hand, so when it is spent the account rests instead of
   * waiting for the reset it last reported.
   */
  constructor(
    accounts: string[],
    private readonly wholeWeek: string[] = [],
  ) {
    this.accounts = [...accounts];
  }

  /**
   * The free account to spend: one with no reserve, then the one with the
   * emptiest week, then the one that has gone longest unpicked. Null when all
   * must wait.
   */
  pick(now = Date.now()): string | null {
    const free = this.accounts.filter((a) => this.freeAt(a, now) <= now);
    const week = (a: string) => this.usage.get(a)?.week.used ?? 0;
    const later = (a: string) => Number(!this.wholeWeek.includes(a));
    const [picked] = free.sort(
      (a, b) => later(a) - later(b) || week(a) - week(b),
    );
    if (!picked) return null;

    this.accounts.splice(this.accounts.indexOf(picked), 1);
    this.accounts.push(picked);
    return picked;
  }

  /** When the first account is free again. */
  nextFree(now = Date.now()): number {
    return Math.min(...this.accounts.map((a) => this.freeAt(a, now)));
  }

  report(account: string, usage: Usage, now = Date.now()) {
    this.usage.set(account, usage);
    if (usage.week.used >= 1) this.refused(account, now);
  }

  /** Rests the account, but not past the reset of a five hours it has spent. */
  refused(account: string, now = Date.now(), rest = REST) {
    const { used = 0, resets = 0 } = this.usage.get(account)?.fiveHour ?? {};
    const known = used >= 1 && resets > now;
    this.resting.set(
      account,
      known ? Math.min(now + rest, resets) : now + rest,
    );
  }

  /** The windows of each account, for the log. */
  toString(): string {
    const percent = (n: number) => `${Math.round(n * 100)}%`;
    return [...this.usage]
      .map(
        ([account, u]) =>
          `${basename(account)} 5h ${percent(u.fiveHour.used)}, week ${percent(u.week.used)}`,
      )
      .join("; ");
  }

  private freeAt(account: string, now: number): number {
    const waits = [this.resting.get(account) ?? now];
    const usage = this.usage.get(account);
    if (usage) {
      const { fiveHour, week } = usage;
      const whole = this.wholeWeek.includes(account);
      if (fiveHour.used >= (whole ? 1 : FIVE_HOUR_CEILING))
        waits.push(fiveHour.resets);
      if (!whole) {
        const lastDay = week.resets - DAY;
        if (week.used >= LAST_DAY_CEILING) waits.push(week.resets);
        else if (week.used >= WEEK_CEILING) waits.push(lastDay);
      }
    }
    return Math.max(...waits);
  }
}
