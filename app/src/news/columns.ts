import type { Database } from "bun:sqlite";

/**
 * Adds the columns a file from an older version lacks. The web and the reader
 * start at the same moment, so the check and the change share one write lock.
 */
export function addColumns(
  db: Database,
  table: string,
  columns: Record<string, "TEXT" | "INTEGER">,
) {
  db.transaction(() => {
    const present = db
      .query<{ name: string }, [string]>(
        "SELECT name FROM pragma_table_info(?)",
      )
      .all(table)
      .map((c) => c.name);
    for (const [name, type] of Object.entries(columns)) {
      if (!present.includes(name))
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }).immediate();
}
