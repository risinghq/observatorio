export { migrations } from "./migrations-list.generated.ts";
import { migrations } from "./migrations-list.generated.ts";

function singleLine(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function statements(sql: string): string[] {
  return sql
    .split("--> statement-breakpoint")
    .map(singleLine)
    .filter((s) => s.length > 0);
}

export async function applyMigrations(db: D1Database): Promise<string[]> {
  await db.exec(
    `CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  );
  const { results } = await db
    .prepare(`SELECT name FROM _migrations`)
    .all<{ name: string }>();
  const done = new Set(results.map((r) => r.name));
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.name)) continue;
    // One transaction per migration, as wrangler applies a file: a failure
    // leaves nothing half-done, and PRAGMA defer_foreign_keys only holds
    // inside a transaction.
    await db.batch([
      ...statements(m.sql).map((s) => db.prepare(s)),
      db.prepare(`INSERT INTO _migrations (name) VALUES (?)`).bind(m.name),
    ]);
    applied.push(m.name);
  }
  return applied;
}
