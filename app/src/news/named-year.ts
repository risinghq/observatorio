const MONTHS =
  "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const IN_YEAR = `en (?:(?:${MONTHS}) (?:de|del) )?(?:19|20)\\d\\d\\b`;
const YEARS = /\b(?:19|20)\d\d\b/g;
const TELLS_WHEN = new RegExp(`\\b${IN_YEAR}`, "i");
/** "En 2019 detuvieron...", "fue capturado en octubre de 2024". */
const RECALLS_STEP = new RegExp(
  `^(?:efeméride|caso histórico|antecedente)|(?:^|[.:] )${IN_YEAR}|\\b(?:det[eu]|captur|interven|intervin|incaut|decomis|conden|sentenci|arrest)\\p{L}*(?: \\p{L}+)? ${IN_YEAR}`,
  "iu",
);

/**
 * The year of an old crime, from a summary that names only years before its
 * story came out. The earliest is the crime's; a later one is the trial's.
 */
export function namedYear(summary: string, published: string): string | null {
  if (!TELLS_WHEN.test(summary)) return null;
  const years = (summary.match(YEARS) ?? []).sort();
  return years.at(-1)! < published.slice(0, 4) ? years[0]! : null;
}

/** Whether the old year is that of the arrest or sentence, not of the crime. */
export const recallsStep = (summary: string): boolean =>
  RECALLS_STEP.test(summary);
