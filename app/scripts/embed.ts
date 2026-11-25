import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { catalogModule } from "../src/catalog-module.ts";
import { readCatalogFiles } from "../src/catalogs.ts";

const here = new URL("../", import.meta.url).pathname;

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".map": "application/json",
  ".txt": "text/plain",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files.push(...(await walk(p)));
    else files.push(p);
  }
  return files;
}

// The declared type keeps an empty list typed: a bare `[]` infers never[].
function webModule(rows: string[], note = ""): string {
  return `${note}export const assets: { path: string; base64: string; type: string }[] = [\n${rows.join("\n")}\n];\n`;
}

async function embedWeb() {
  const dist = join(here, "web/dist");
  let files: string[] = [];
  try {
    files = (await walk(dist)).sort();
  } catch {
    await Bun.write(
      join(here, "src/web-assets.generated.ts"),
      webModule(
        [],
        "// web/dist is not built; run `bun run build:web` then `bun scripts/embed.ts`\n",
      ),
    );
    console.log("web/dist missing: wrote empty web-assets.generated.ts");
    return;
  }
  const rows: string[] = [];
  for (const f of files) {
    const rel = relative(dist, f).replaceAll("\\", "/");
    const ext = f.slice(f.lastIndexOf("."));
    const type = TYPES[ext];
    if (!type) {
      console.error(`sin tipo MIME para ${rel}`);
      process.exit(1);
    }
    const content = (await readFile(f)).toString("base64");
    rows.push(`  { path: "/${rel}", base64: "${content}", type: "${type}" },`);
  }
  await Bun.write(join(here, "src/web-assets.generated.ts"), webModule(rows));
  console.log(`embedded ${rows.length} web assets`);
}

async function embedCatalogs() {
  const catalogs = await readCatalogFiles(join(here, "../catalogs"));
  await Bun.write(
    join(here, "src/catalogs.generated.ts"),
    catalogModule(catalogs),
  );
  console.log(`embedded ${catalogs.length} catalogs`);
}

await embedWeb();
await embedCatalogs();
