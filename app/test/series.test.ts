import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApp } from "../src/api.ts";
import { accountsDb, newsDb, pageStore, testConfig } from "./helpers.ts";

const INDEX = JSON.stringify({ months: ["2026-01"], modalities: [] });

// The public map reads the series without a session, so the site has a login.
function site() {
  const dir = mkdtempSync(join(tmpdir(), "series-"));
  writeFileSync(join(dir, "sidpol.json"), INDEX);
  writeFileSync(join(dir, "districts.geojson"), "{}");
  writeFileSync(join(dir, "secret.txt"), "no");
  const config = testConfig({ siteOrigin: "https://obs.test", seriesDir: dir });
  const app = createApp(accountsDb(), newsDb(), pageStore(), config);
  return async (path: string) => app.request(`/api/v1${path}`);
}

test("a visitor without a session reads the series and nothing else", async () => {
  const get = site();
  const index = await get("/series/sidpol.json");
  expect(index.headers.get("content-type")).toBe("application/json");
  expect(await index.text()).toBe(INDEX);
  const outlines = await get("/series/districts.geojson");
  expect(outlines.headers.get("content-type")).toBe("application/geo+json");
  expect((await get("/groups")).status).toBe(401);
});

test("a missing file or a name outside the contract answers 404", async () => {
  const get = site();
  for (const name of ["sidpol-robo.json", "secret.txt", "..%2Fsidpol.json"])
    expect((await get(`/series/${name}`)).status).toBe(404);
});
