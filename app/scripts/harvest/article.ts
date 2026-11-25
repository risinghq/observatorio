import { decodeEntities } from "./feeds.ts";

const MAX_CHARS = 15_000;
const MIN_PARAGRAPH = 40;

/**
 * The body as text in the charset its Content-Type names. Exitosa serves its
 * articles in ISO-8859-1, which a UTF-8 read turns into replacement marks.
 */
export function decodeBody(bytes: ArrayBuffer, contentType: string | null) {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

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
  if (paragraphs.join(" ").length < 300) {
    const parts: string[] = [];
    const cleaned = await new HTMLRewriter()
      .on(".paddingnota blockquote, .paddingnota script, .paddingnota style", {
        element(el) {
          el.remove();
        },
      })
      .transform(new Response(html))
      .text();
    const body = new HTMLRewriter().on(".paddingnota", {
      text(chunk) {
        parts.push(chunk.text);
      },
    });
    await body.transform(new Response(cleaned)).text();
    const text = decodeEntities(parts.join("")).replace(/\s+/g, " ").trim();
    if (text.length > paragraphs.join(" ").length)
      return text.slice(0, MAX_CHARS);
  }
  let out = "";
  for (const p of paragraphs) {
    if (out.length + p.length > MAX_CHARS) break;
    out += `${p}\n\n`;
  }
  return out.trim();
}
