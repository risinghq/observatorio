import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const here = new URL("../", import.meta.url).pathname;
const drizzle = join(here, "drizzle");

const journal = JSON.parse(
  await readFile(join(drizzle, "meta/_journal.json"), "utf8"),
);
const files = new Set(await readdir(drizzle));

const rows: string[] = [];
const imports: string[] = [];
for (const [i, entry] of journal.entries.entries()) {
  const tag: string = entry.tag;
  const file = `${tag}.sql`;
  if (!files.has(file)) {
    throw new Error(`journal entry ${tag} has no ${file} in drizzle/`);
  }
  const varName = `m${i}`;
  imports.push(
    `import ${varName} from "../../drizzle/${file}" with { type: "text" };`,
  );
  rows.push(`  { name: ${JSON.stringify(tag)}, sql: ${varName} },`);
}

await Bun.write(
  join(here, "src/db/migrations-list.generated.ts"),
  `${imports.join("\n")}

export const migrations: { name: string; sql: string }[] = [
${rows.join("\n")}
];
`,
);
console.log(`generated ${rows.length} migrations`);
