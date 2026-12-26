import type { Place, Query } from "../router.ts";

/** The list of the cases the press accuses a group of, narrowed by a filter. */
export const casesOf = (group: number, filter: Query): Place => ({
  page: "casos",
  query: { group: String(group), accused: "1", ...filter },
});
