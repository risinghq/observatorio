import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Database } from "bun:sqlite";

import { runCli } from "../src/cli.ts";
import { migrations } from "../src/db/migrations.ts";
import { parseCatalog } from "../src/catalogs.ts";
import { catalogs } from "../src/catalogs.generated.ts";
import { testConfig } from "./helpers.ts";

describe("cli", () => {
  test("seed works without a catalogs dir, from the embedded catalog", async () => {
    const cwd = process.cwd();
    process.chdir(mkdtempSync(join(tmpdir(), "obs-cli-")));
    try {
      const dbPath = join(process.cwd(), "seeded.db");
      const ok = await runCli(
        ["seed"],
        testConfig({ catalogsDir: null, dbPath }),
      );
      expect(ok).toBe(true);

      const sqlite = new Database(dbPath, { readonly: true });
      const types = sqlite.query("select count(*) c from node_types").get() as {
        c: number;
      };
      const nodes = sqlite.query("select count(*) c from nodes").get() as {
        c: number;
      };
      expect(types.c).toBe(
        catalogs.reduce(
          (sum, file) => sum + parseCatalog(file.yaml).node_types.length,
          0,
        ),
      );
      expect(nodes.c).toBe(60);
    } finally {
      process.chdir(cwd);
    }
  });

  test("migrations list covers every journal entry", async () => {
    const journal = JSON.parse(
      await Bun.file(
        new URL("../drizzle/meta/_journal.json", import.meta.url),
      ).text(),
    );
    const names = migrations.map((m) => m.name);
    for (const entry of journal.entries) {
      expect(names).toContain(entry.tag);
    }
    expect(names.length).toBe(journal.entries.length);
  });
});
