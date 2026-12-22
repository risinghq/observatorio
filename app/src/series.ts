import { join } from "node:path";

import { Hono } from "hono";

const NAME = /^[a-z0-9-]+\.(json|geojson)$/;

/** The map's static files (docs/series.md), which `pipelines/` writes. */
export function seriesRoutes(dir: string): Hono {
  const routes = new Hono();
  routes.get("/:name", async (c) => {
    const name = c.req.param("name");
    const file = NAME.test(name) ? Bun.file(join(dir, name)) : null;
    if (!file || !(await file.exists()))
      return c.json({ error: "not_found" }, 404);
    return c.body(file.stream(), 200, {
      "content-type": name.endsWith(".geojson")
        ? "application/geo+json"
        : "application/json",
      "cache-control": "public, max-age=300",
    });
  });
  return routes;
}
