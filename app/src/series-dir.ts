import { join } from "node:path";

import type { SeriesStore } from "./series.ts";

/** Series files in a local folder, for the Base and for development. */
export function dirSeries(dir: string): SeriesStore {
  return {
    async get(name) {
      const file = Bun.file(join(dir, name));
      return (await file.exists()) ? file.stream() : null;
    },
  };
}
