import { Database } from "bun:sqlite";

import { resolveConfig, type Config } from "./config.ts";
import { BunSqliteD1 } from "./db/bun-d1.ts";
import { applyMigrations, openDatabase } from "./db/index.ts";
import { loadCatalogDir } from "./catalogs.ts";
import { seed } from "./seed.ts";

const USAGE = `usage: observatorio <command>

  migrate           apply schema migrations to the local database
  catalogs load     load every catalogs/*.yaml into the database
  seed              load catalogs and insert the synthetic dataset
  serve             run the API and web app over a local SQLite file
`;

export async function runCli(args: string[], config: Config): Promise<boolean> {
  const open = async () => {
    const sqlite = new Database(config.dbPath);
    sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    const d1 = new BunSqliteD1(sqlite);
    await applyMigrations(d1);
    return openDatabase(d1);
  };

  switch (args[0]) {
    case "migrate": {
      await open();
      console.log("migrations applied");
      return true;
    }
    case "catalogs": {
      if (args[1] !== "load") return false;
      const dir = args[2] ?? config.catalogsDir;
      const domains = await loadCatalogDir(await open(), dir);
      console.log(`catalogs loaded: ${domains.join(", ")}`);
      return true;
    }
    case "seed": {
      await seed(await open(), config);
      return true;
    }
    default:
      if (args.length > 0) console.log(USAGE);
      return false;
  }
}

if (import.meta.main) {
  const config = resolveConfig("local", process.env);
  if (!(await runCli(process.argv.slice(2), config))) {
    console.log(USAGE);
  }
}
