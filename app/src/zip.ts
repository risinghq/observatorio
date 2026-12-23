import { crc32, deflateRawSync } from "node:zlib";

import { Zip } from "fflate";

/** A file already packed with raw deflate. */
export type ZipEntry = {
  name: string;
  size: number;
  crc: number;
  body: Uint8Array<ArrayBuffer>;
};

export const packed = (name: string, bytes: Uint8Array): ZipEntry => ({
  name,
  size: bytes.length,
  crc: crc32(bytes),
  body: deflateRawSync(bytes),
});

/**
 * A ZIP written one entry at a time, as the reader takes it. Hundreds of pages
 * never sit in memory together, and other requests run between two entries.
 */
export function zipStream(entries: Iterable<ZipEntry>): ReadableStream {
  const left = entries[Symbol.iterator]();
  let zip: Zip;
  return new ReadableStream<Uint8Array>({
    start(out) {
      zip = new Zip((err, chunk, final) => {
        if (err) return out.error(err);
        out.enqueue(chunk);
        if (final) out.close();
      });
    },
    async pull() {
      await Bun.sleep(0);
      const next = left.next();
      if (next.done) return zip.end();
      const { name, size, crc, body } = next.value;
      const file: Parameters<Zip["add"]>[0] = {
        filename: name,
        size,
        crc,
        compression: 8,
      };
      zip.add(file);
      file.ondata!(null, body, true);
    },
  });
}
