import { limaDate } from "./article.ts";
import type { PageStore } from "./pages.ts";
import type { NewsStore, Story } from "./store.ts";

/** A Facebook post as it was read, in `posts/PAGE/POST/post.json`. */
type Post = {
  url: string | null;
  /** Seconds since 1970. */
  time: number | null;
  page: { id: string; name: string } | null;
  text: string | null;
  /** What the post it passes on says. */
  sharedText: string;
};

const TITLE = 140;

/** Posts imitate bold with mathematical letters, which no search matches. */
const ordinary = (text: string) =>
  text.replace(/[\u{1D400}-\u{1D7FF}]+/gu, (styled) =>
    styled.normalize("NFKC"),
  );

/** A line without its hash signs and the icons that open many posts. */
const plain = (line: string) =>
  line
    .replace(/#(?=[\p{L}\p{N}])/gu, "")
    .replace(/^[^\p{L}\p{N}¿¡"“«]+/u, "")
    .trim();

/** True when a line says something besides its tags. */
const hasWords = (line: string) =>
  /\p{L}{3}/u.test(line.replace(/#[\p{L}\p{N}_]+/gu, ""));

/** The first line with words. A tag inside a sentence is one of its words. */
function titleOf(text: string): string {
  const line = plain(text.split("\n").find(hasWords) ?? "");
  if (line.length <= TITLE) return line;
  return `${line.slice(0, line.lastIndexOf(" ", TITLE))}…`;
}

/** The words of a caption file, without its numbers and times. */
const spoken = (srt: string) =>
  srt
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^\d+$/.test(l.trim()) && !l.includes("-->"))
    .join(" ");

/** The post as a story, or null when it lacks its address, day or page. */
function storyOf(post: Post, captions: string[]) {
  if (!post.url || !post.time || !post.page) return null;
  const written = ordinary(
    [post.text, post.sharedText].filter(Boolean).join("\n\n"),
  );
  const said = captions.map(spoken).filter(Boolean);
  return {
    outlet: `${post.page.name.trim()} (Facebook)`,
    url: post.url,
    title: titleOf(written),
    published: limaDate(new Date(post.time * 1000).toISOString()),
    text: [written, ...said.map((s) => `Subtítulos del video: ${s}`)]
      .filter(Boolean)
      .join("\n\n"),
  } satisfies Story & { outlet: string };
}

/**
 * Stores a post as a story, and the post's own data as the story's page. No
 * collector asks Facebook for either.
 */
export function keepPost(
  store: NewsStore,
  pages: PageStore,
  raw: Uint8Array,
  captions: string[],
): "stored" | "known" | "incomplete" | "not stored" {
  const story = storyOf(JSON.parse(new TextDecoder().decode(raw)), captions);
  if (!story) return "incomplete";
  const { outlet, url } = story;
  const saved = store.db.query<
    { id: number; status: string; published: string | null },
    [string]
  >("SELECT id, status, published FROM articles WHERE url = ?");
  if (saved.get(url)) return "known";

  store.addListing(outlet, "posts", [story], false);
  const { id, status, published } = saved.get(url)!;
  if (status !== "stored") return "not stored";
  pages.keep({ id, outlet, url, published }, raw, "application/json");
  return "stored";
}
