import {
  ARMS_NAMES,
  ATTACKERS_NAMES,
  BACKING_NAMES,
  CRIME_NAMES,
  DEMAND_NAMES,
  MOTIVE_NAMES,
  OUTCOME_NAMES,
  SETTING_NAMES,
  SHIFT_NAMES,
  STATE_NAMES,
  TARGET_NAMES,
  TRADE_NAMES,
  VEHICLE_NAMES,
  WAY_NAMES,
} from "../../src/news/labels.ts";
import type { Act, Count } from "./api.ts";

const NUMBER = new Intl.NumberFormat("es-PE");
const DAY = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const MONTH = new Intl.DateTimeFormat("es-PE", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const MOMENT = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Lima",
});

/** The day and the time in Lima. */
export const formatMoment = (iso: string): string =>
  MOMENT.format(new Date(iso));

export const formatCount = (n: number): string => NUMBER.format(n);

export const formatDay = (iso: string): string =>
  DAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

/** The date of an act, with no more detail than the press gives. */
export const formatWhen = ({ date, dated }: Pick<Act, "date" | "dated">) =>
  dated === 3
    ? date.slice(0, 4)
    : dated === 2
      ? MONTH.format(new Date(date))
      : dated === 4
        ? `sin fecha, con novedad el ${formatDay(date)}`
        : formatDay(date);

export const plural = (n: number, one: string, many: string): string =>
  `${formatCount(n)} ${n === 1 ? one : many}`;

const named = (names: Record<string, string>, code: string) =>
  names[code] ?? code;
export const crimeName = (code: string): string => named(CRIME_NAMES, code);
export const armsName = (code: string): string => named(ARMS_NAMES, code);
export const backingName = (code: string): string => named(BACKING_NAMES, code);
export const targetName = (code: string): string => named(TARGET_NAMES, code);
export const tradeName = (code: string): string => named(TRADE_NAMES, code);
export const shiftName = (code: string): string => named(SHIFT_NAMES, code);
export const settingName = (code: string): string => named(SETTING_NAMES, code);
export const wayName = (code: string): string => named(WAY_NAMES, code);
export const motiveName = (code: string): string => named(MOTIVE_NAMES, code);
export const vehicleName = (code: string): string => named(VEHICLE_NAMES, code);
export const attackersName = (code: string): string =>
  named(ATTACKERS_NAMES, code);
export const demandName = (code: string): string => named(DEMAND_NAMES, code);
export const outcomeName = (code: string): string => named(OUTCOME_NAMES, code);
/** Takes a state or an act's outcome: one that is not a state leaves it open. */
export const stateName = (code: string): string =>
  (STATE_NAMES as Record<string, string>)[code] ?? STATE_NAMES.abierto;

/** "Extorsión, captura":the crime, then what the story reports about it. */
export const actTitle = (act: Act): string =>
  act.outcome === "otro"
    ? crimeName(act.crime)
    : `${crimeName(act.crime)}, ${outcomeName(act.outcome).toLowerCase()}`;

export const countList = (
  counts: Count[],
  name: (value: string) => string,
): string => counts.map(([v, n]) => `${name(v)} ${n}`).join(", ");

/** Without accents or capitals, so "jauria" finds "La Nueva Jauría". */
export const fold = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
