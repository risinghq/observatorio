import type { Cell, Sheet } from "../xlsx.ts";
import { workbook } from "../xlsx.ts";
import type { Act, GroupRef } from "./acts-query.ts";
import {
  CRIME_NAMES,
  OUTCOME_NAMES,
  peopleText,
  roleText,
  TARGET_NAMES,
} from "./labels.ts";

const COLUMNS: [string, number][] = [
  ["N.º de caso", 12],
  ["Fecha", 12],
  ["Fecha exacta", 24],
  ["Última captura, incautación o condena posterior", 24],
  ["Delito", 20],
  ["Qué pasó", 14],
  ["Departamento", 16],
  ["Provincia", 18],
  ["Distrito", 20],
  ["Lugar", 28],
  ["Ubigeo", 9],
  ["Víctima", 20],
  ["Personas", 40],
  ["Grupos", 40],
  ["Resumen", 90],
  ["Modalidad", 60],
  ["Arma", 24],
  ["Noticias", 9],
  ["Fuentes", 80],
];

/** How much of the date the press gives, by `dated`. */
const EXACT = [
  "No, es la de publicación",
  "Sí",
  "Solo el mes",
  "Solo el año",
  "No, es la de la primera novedad",
];

const STORY_COLUMNS: [string, number][] = [
  ["N.º de caso", 12],
  ["Medio", 20],
  ["Publicada", 12],
  ["Titular", 80],
  ["Copia sin internet", 24],
  ["Dirección", 80],
  ["Copia tomada (UTC)", 22],
  ["SHA-256 de la copia", 68],
];

/** A story of an act, and its page when the download holds it. */
export type SheetStory = {
  act: number;
  outlet: string;
  published: string;
  title: string;
  url: string;
  file: string | null;
  fetched_at: string | null;
  sha256: string | null;
};

export type SheetAct = Act & { groups: GroupRef[]; urls: string };

/** The filtered acts as a workbook, for a report made outside the app. */
export function actsWorkbook(
  acts: SheetAct[],
  places: Map<string, string>,
  stories?: SheetStory[],
): Uint8Array<ArrayBuffer> {
  const place = (ubigeo: string | null, digits: number) =>
    ubigeo && ubigeo.length >= digits
      ? places.get(ubigeo.slice(0, digits))
      : null;
  const name = (names: Record<string, string>, code: string) =>
    names[code] ?? code;
  return workbook([
    {
      name: "Casos",
      header: COLUMNS.map(([title]) => title),
      widths: COLUMNS.map(([, width]) => width),
      rows: acts.map((a): Cell[] => [
        a.id,
        a.date,
        EXACT[a.dated],
        a.moved,
        name(CRIME_NAMES, a.crime),
        name(OUTCOME_NAMES, a.outcome),
        place(a.ubigeo, 2),
        place(a.ubigeo, 4),
        place(a.ubigeo, 6),
        a.spot,
        a.ubigeo,
        a.target && name(TARGET_NAMES, a.target),
        peopleText(a.people),
        a.groups.map((g) => `${g.name}, ${roleText(g)}`).join("; "),
        a.summary,
        a.method,
        a.weapon,
        a.stories,
        a.urls,
      ]),
    },
    ...(stories ? [storySheet(stories)] : []),
  ]);
}

const storySheet = (stories: SheetStory[]): Sheet => ({
  name: "Noticias",
  header: STORY_COLUMNS.map(([title]) => title),
  widths: STORY_COLUMNS.map(([, width]) => width),
  rows: stories.map((s) => [
    s.act,
    s.outlet,
    s.published,
    s.title,
    s.file ? { text: s.file, href: s.file } : "No incluida",
    s.url,
    s.fetched_at?.slice(0, 19).replace("T", " "),
    s.sha256,
  ]),
});
