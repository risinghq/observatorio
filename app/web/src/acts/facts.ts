import {
  HARM_NAMES,
  peopleText,
  THREAT_NAMES,
} from "../../../src/news/labels.ts";
import type { Act, ActDetail } from "../api.ts";
import {
  attackersName,
  formatCount,
  motiveName,
  plural,
  settingName,
  shiftName,
  targetName,
  tradeName,
  vehicleName,
} from "../format.ts";

export type Fact = [name: string, value: string];

/** What the press tells of the attack, without what it leaves unsaid. */
export function attackFacts(act: Act, detail: ActDetail): Fact[] {
  const { threats, attackers, vehicle, victims, companies } = detail;
  const facts: [string, string | null][] = [
    ["Exigen", demandText(detail)],
    ["Víctimas", tally(victims.map(victimText))],
    [
      "Contra",
      act.target && act.target !== "otro" ? targetName(act.target) : null,
    ],
    ["Empresa", companies.join(", ")],
    // One person described is already counted.
    [
      "Personas",
      countPeople(act) > victims.length ? peopleText(act.people) : null,
    ],
    [
      "Ataque",
      phrase([
        ...threats.map((t) => THREAT_NAMES[t]),
        attackers && attackersName(String(Math.min(attackers, 3))),
        vehicle && vehicleName(vehicle),
      ]),
    ],
    ["Modalidad", capital(act.method)],
    ["Arma", capital(act.weapon)],
    [
      "Motivo",
      detail.motive && detail.motive !== "otro"
        ? motiveName(detail.motive)
        : null,
    ],
    ["Hora", hourText(detail)],
    ["Sitio", capital(act.spot)],
    [
      "Entorno",
      detail.setting && detail.setting !== "otro"
        ? settingName(detail.setting)
        : null,
    ],
  ];
  return facts.filter((fact): fact is Fact => !!fact[1]);
}

const countPeople = ({ people }: Act): number =>
  Object.values(people).reduce((sum: number, n) => sum + (n ?? 0), 0);

const capital = (text: string | null): string | null =>
  text && text[0]!.toUpperCase() + text.slice(1);

const PER_PERIOD: Record<string, string> = {
  diario: " por día",
  semanal: " por semana",
  mensual: " por mes",
};

/** The reader writes "unico" also when no story says that it repeats. */
function demandText({ amount, currency, period }: ActDetail): string | null {
  if (!amount) return null;
  const sign = currency === "dolares" ? "US$" : "S/";
  return `${sign} ${formatCount(amount)}${PER_PERIOD[period ?? ""] ?? ""}`;
}

const WHO = { hombre: "Hombre", mujer: "Mujer" };

/** "Hombre muerto, chofer de transporte, 35 años" */
function victimText(victim: ActDetail["victims"][number]): string {
  const { harm, sex, age, trade } = victim;
  const [man, person] = HARM_NAMES[harm];
  return [
    `${sex ? WHO[sex] : "Persona"} ${sex === "hombre" ? man : person}`,
    trade && trade !== "otro" && tradeName(trade).toLowerCase(),
    age !== null && plural(age, "año", "años"),
  ]
    .filter(Boolean)
    .join(", ");
}

/** "Persona muerta (10); Mujer herida" */
function tally(texts: string[]): string {
  const times = new Map<string, number>();
  for (const text of texts) times.set(text, (times.get(text) ?? 0) + 1);
  return [...times]
    .map(([text, n]) => (n === 1 ? text : `${text} (${n})`))
    .join("; ");
}

const hourText = ({ hour, shift }: ActDetail): string | null =>
  phrase([shift && shiftName(shift), hour !== null && `${hour} h`]);

/** "Disparos, dos atacantes, en moto" */
function phrase(parts: (string | null | 0 | false)[]): string | null {
  return capital(parts.filter(Boolean).join(", ").toLowerCase()) || null;
}
