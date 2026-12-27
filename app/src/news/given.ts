import type { PageStore } from "./pages.ts";
import type { NewsStore, Story } from "./store.ts";

/** A story that comes from a file of ours, not from an outlet's site. */
export type GivenStory = Story & { outlet: string };

/** Stores the story, and `raw` as its original page. No collector asks for either. */
export function keepGiven(
  store: NewsStore,
  pages: PageStore,
  listing: string,
  story: GivenStory,
  raw: Uint8Array,
): "stored" | "known" | "not stored" {
  const { outlet, url } = story;
  const saved = store.db.query<
    { id: number; status: string; published: string | null },
    [string]
  >("SELECT id, status, published FROM articles WHERE url = ?");
  if (saved.get(url)) return "known";

  store.addListing(outlet, listing, [story], false);
  const { id, status, published } = saved.get(url)!;
  if (status !== "stored") return "not stored";
  pages.keep({ id, outlet, url, published }, raw, "application/json");
  return "stored";
}
