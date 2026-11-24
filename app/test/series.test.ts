import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApp } from "../src/api.ts";
import { ensureLocalAdmin } from "../src/auth.ts";
import { dirSeries } from "../src/series-dir.ts";
import { r2Series, type SeriesStore } from "../src/series.ts";
import { sqliteDb, testConfig } from "./helpers.ts";

const INDEX = JSON.stringify({ months: ["2026-01"], modalities: [] });

async function appWith(store: SeriesStore) {
  const db = await sqliteDb();
  const config = testConfig();
  await ensureLocalAdmin(db, config);
  return createApp(db, config, undefined, store);
}

const FILES: Record<string, string> = {
  "sidpol.json": INDEX,
  "districts.geojson": "{}",
  "secret.txt": "no",
};

/** The slice of R2 that r2Series reads. Miniflare's R2 body is a Node stream Bun cannot send. */
const bucket = {
  async get(name: string) {
    const text = FILES[name];
    return text === undefined ? null : { body: new Blob([text]).stream() };
  },
} as unknown as R2Bucket;

async function local() {
  const dir = mkdtempSync(join(tmpdir(), "series-"));
  for (const [name, text] of Object.entries(FILES)) {
    writeFileSync(join(dir, name), text);
  }
  return appWith(dirSeries(dir));
}

async function cloud() {
  return appWith(r2Series(bucket));
}

for (const [label, make] of [
  ["a folder", local],
  ["R2", cloud],
] as const) {
  describe(`series from ${label}`, () => {
    test("serves a series file as JSON", async () => {
      const app = await make();
      const res = await app.fetch(
        new Request("http://t/api/v1/series/sidpol.json"),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/json");
      expect(await res.text()).toBe(INDEX);
    });

    test("serves the district outlines as GeoJSON", async () => {
      const app = await make();
      const res = await app.fetch(
        new Request("http://t/api/v1/series/districts.geojson"),
      );
      expect(res.headers.get("content-type")).toBe("application/geo+json");
    });

    test("answers 404 for a missing file or a name outside the contract", async () => {
      const app = await make();
      for (const name of [
        "sidpol-robo.json",
        "secret.txt",
        "..%2Fsidpol.json",
      ]) {
        const res = await app.fetch(
          new Request(`http://t/api/v1/series/${name}`),
        );
        expect(res.status).toBe(404);
      }
    });
  });
}

test("without a store every series is missing", async () => {
  const db = await sqliteDb();
  const config = testConfig();
  await ensureLocalAdmin(db, config);
  const app = createApp(db, config);
  const res = await app.fetch(
    new Request("http://t/api/v1/series/sidpol.json"),
  );
  expect(res.status).toBe(404);
});
