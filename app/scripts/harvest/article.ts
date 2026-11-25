import { decodeEntities } from "./feeds.ts";

const MAX_CHARS = 15_000;
const MIN_PARAGRAPH = 40;

/**
 * The article's paragraphs as plain text. Menus, captions and bylines are
 * short, so paragraphs under 40 characters are left out.
 */
export async function articleText(html: string): Promise<string> {
  const paragraphs: string[] = [];
  let current: string[] | null = null;
  const rewriter = new HTMLRewriter().on("p", {
    element(el) {
      current = [];
      el.onEndTag(() => {
        const text = decodeEntities((current ?? []).join(""))
          .replace(/\s+/g, " ")
          .trim();
        if (text.length >= MIN_PARAGRAPH) paragraphs.push(text);
        current = null;
      });
    },
    text(chunk) {
      current?.push(chunk.text);
    },
  });
  await rewriter.transform(new Response(html)).text();
  let out = "";
  for (const p of paragraphs) {
    if (out.length + p.length > MAX_CHARS) break;
    out += `${p}\n\n`;
  }
  return out.trim();
}
