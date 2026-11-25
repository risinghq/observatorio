import { readdirSync } from "node:fs";
import { join } from "node:path";

import { $ } from "bun";

const BUCKET = "observatorio-series";
const dir = process.argv[2] ?? "series";

const names = readdirSync(dir).filter((n) =>
  /^[a-z0-9-]+\.(json|geojson)$/.test(n),
);
if (names.length === 0) {
  console.error(`no hay series en ${dir}: corre antes mise run series`);
  process.exit(1);
}

// An index names its modality files, so the indexes go last: a reader never
// sees an index that points at a file not yet uploaded.
const INDEXES = new Set(["sidpol.json", "turnos.json"]);
names.sort((a, b) => Number(INDEXES.has(a)) - Number(INDEXES.has(b)));

for (const name of names) {
  const type = name.endsWith(".geojson")
    ? "application/geo+json"
    : "application/json";
  await $`bunx wrangler r2 object put ${BUCKET}/${name} --file ${join(dir, name)} --content-type ${type} --remote`;
}
