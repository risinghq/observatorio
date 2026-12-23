import type { Cell } from "../xlsx.ts";
import { workbook } from "../xlsx.ts";
import type { Act, GroupRef } from "./acts-api.ts";
import {
  CRIME_NAMES,
  OUTCOME_NAMES,
  ROLE_NAMES,
  TARGET_NAMES,
} from "./labels.ts";

const COLUMNS: [string, number][] = [
  ["Fecha", 12],
  ["Fecha exacta", 12],
  ["Delito", 20],
  ["Hecho", 14],
  ["Departamento", 16],
  ["Provincia", 18],
  ["Distrito", 20],
  ["Lugar", 28],
  ["Ubigeo", 9],
  ["Víctima", 20],
  ["Grupos", 40],
  ["Resumen", 90],
  ["Modalidad", 60],
  ["Arma", 24],
  ["Noticias", 9],
  ["Fuentes", 80],
];

export type SheetAct = Act & { groups: GroupRef[]; urls: string };

/** The filtered acts as a workbook, for a report made outside the app. */
export function actsWorkbook(
  acts: SheetAct[],
  places: Map<string, string>,
): Uint8Array {
  const place = (ubigeo: string | null, digits: number) =>
    ubigeo && ubigeo.length >= digits
      ? places.get(ubigeo.slice(0, digits))
      : null;
  const name = (names: Record<string, string>, code: string) =>
    names[code] ?? code;
  return workbook([
    {
      name: "Hechos",
      header: COLUMNS.map(([title]) => title),
      widths: COLUMNS.map(([, width]) => width),
      rows: acts.map((a): Cell[] => [
        a.date,
        a.dated ? "Sí" : "No, es la de publicación",
        name(CRIME_NAMES, a.crime),
        name(OUTCOME_NAMES, a.outcome),
        place(a.ubigeo, 2),
        place(a.ubigeo, 4),
        place(a.ubigeo, 6),
        a.spot,
        a.ubigeo,
        a.target && name(TARGET_NAMES, a.target),
        a.groups
          .map((g) => `${g.name} (${name(ROLE_NAMES, g.role)})`)
          .join("; "),
        a.summary,
        a.method,
        a.weapon,
        a.stories,
        a.urls,
      ]),
    },
  ]);
}
