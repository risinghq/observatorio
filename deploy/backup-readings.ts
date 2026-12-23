// Copies what the reader and the analysts made, without the stories' text. Each
// reading keeps its story's url, so it also fits a corpus collected anew.
import { Database } from "bun:sqlite";

const [from, to] = process.argv.slice(2) as [string, string];
const db = new Database(from);
db.exec("PRAGMA busy_timeout = 10000");
db.query("ATTACH ? AS copy").run(to);
db.transaction(() => {
  for (const table of [
    "incidents",
    "incident_groups",
    "groups",
    "act_ids",
    "act_members",
    "act_left",
    "act_apart",
  ])
    db.exec(`CREATE TABLE copy.${table} AS SELECT * FROM main.${table}`);
  db.exec(`CREATE TABLE copy.readings AS
    SELECT r.*, a.url FROM main.readings r JOIN main.articles a ON a.id = r.article_id
    WHERE r.status IN ('read', 'failed')`);
})();
db.close();
