import m0 from "../../drizzle/0000_modern_mentallo.sql" with { type: "text" };
import m1 from "../../drizzle/0001_review.sql" with { type: "text" };
import m2 from "../../drizzle/0002_login.sql" with { type: "text" };
import m3 from "../../drizzle/0003_passkeys.sql" with { type: "text" };
import m4 from "../../drizzle/0004_harvest.sql" with { type: "text" };
import m5 from "../../drizzle/0005_sources.sql" with { type: "text" };
import m6 from "../../drizzle/0006_views.sql" with { type: "text" };
import m7 from "../../drizzle/0007_multi_domain.sql" with { type: "text" };
import m8 from "../../drizzle/0008_exitosa_source.sql" with { type: "text" };
import m9 from "../../drizzle/0009_machine_evidence.sql" with { type: "text" };
import m10 from "../../drizzle/0010_query_indexes.sql" with { type: "text" };
import m11 from "../../drizzle/0011_domain_free_nodes.sql" with { type: "text" };
import m12 from "../../drizzle/0012_drop_layout.sql" with { type: "text" };
import m13 from "../../drizzle/0013_node_distinct.sql" with { type: "text" };

export const migrations: { name: string; sql: string }[] = [
  { name: "0000_modern_mentallo", sql: m0 },
  { name: "0001_review", sql: m1 },
  { name: "0002_login", sql: m2 },
  { name: "0003_passkeys", sql: m3 },
  { name: "0004_harvest", sql: m4 },
  { name: "0005_sources", sql: m5 },
  { name: "0006_views", sql: m6 },
  { name: "0007_multi_domain", sql: m7 },
  { name: "0008_exitosa_source", sql: m8 },
  { name: "0009_machine_evidence", sql: m9 },
  { name: "0010_query_indexes", sql: m10 },
  { name: "0011_domain_free_nodes", sql: m11 },
  { name: "0012_drop_layout", sql: m12 },
  { name: "0013_node_distinct", sql: m13 },
];
