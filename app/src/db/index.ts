import { drizzle } from "drizzle-orm/d1";

import * as schema from "./schema.ts";

export { schema };
export { applyMigrations, migrations } from "./migrations.ts";

export type AppDatabase = ReturnType<typeof openDatabase>;

export function openDatabase(client: D1Database) {
  return drizzle(client, { schema });
}
