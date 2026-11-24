import m0 from "../../drizzle/0000_modern_mentallo.sql" with { type: "text" };

export const migrations: { name: string; sql: string }[] = [
  { name: "0000_modern_mentallo", sql: m0 },
];
