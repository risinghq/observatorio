const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Decodes the HTML entities a feed or article leaves in its text. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code =
        e[1] === "x" || e[1] === "X"
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * The body as text in the charset its Content-Type names. Exitosa serves its
 * articles in ISO-8859-1, which a UTF-8 read turns into replacement marks. A
 * sitemap served as a .gz file arrives still compressed.
 */
export function decodeBody(body: ArrayBuffer, contentType: string | null) {
  const [first, second] = new Uint8Array(body);
  const gzipped = first === 0x1f && second === 0x8b;
  const bytes = gzipped ? Bun.gunzipSync(new Uint8Array(body)) : body;

  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}
