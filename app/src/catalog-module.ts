import { catalogNames, parseCatalogSet, type CatalogFile } from "./catalogs.ts";

/**
 * The source of catalogs.generated.ts: each catalog's YAML, for the Worker to
 * load, and every code's Spanish name, for the web and the export to show.
 */
export function catalogModule(files: CatalogFile[]): string {
  const set = parseCatalogSet(files);
  const rows = files.map(
    (f) =>
      `  { name: ${JSON.stringify(f.name)}, yaml: ${JSON.stringify(f.yaml)} },`,
  );
  const names = JSON.stringify(catalogNames(set), null, 2);
  return `export const catalogs = [\n${rows.join("\n")}\n];\n\nexport const names = ${names};\n`;
}
