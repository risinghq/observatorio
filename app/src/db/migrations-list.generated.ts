import m0 from "../../drizzle/0000_modern_mentallo.sql" with { type: "text" };
import m1 from "../../drizzle/0001_review.sql" with { type: "text" };
import m2 from "../../drizzle/0002_login.sql" with { type: "text" };

export const migrations: { name: string; sql: string }[] = [
  { name: "0000_modern_mentallo", sql: m0 },
  { name: "0001_review", sql: m1 },
  { name: "0002_login", sql: m2 },
];
