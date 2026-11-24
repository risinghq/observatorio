import { Hono } from "hono";

/**
 * The map's static files (docs/series.md). `pipelines/` writes them; the
 * cloud reads them from R2 and the Base from a folder beside the executable.
 */
export type SeriesStore = {
  get(name: string): Promise<BodyInit | null>;
};

const NAME = /^[a-z0-9-]+\.(json|geojson)$/;

export function r2Series(bucket: R2Bucket): SeriesStore {
  return {
    async get(name) {
      const object = await bucket.get(name);
      return object ? object.body : null;
    },
  };
}

export function seriesRoutes(store: SeriesStore | undefined): Hono {
  const routes = new Hono();
  routes.get("/:name", async (c) => {
    const name = c.req.param("name");
    const body = NAME.test(name) && store ? await store.get(name) : null;
    if (body === null) return c.json({ error: "serie no encontrada" }, 404);
    return c.body(body as never, 200, {
      "content-type": name.endsWith(".geojson")
        ? "application/geo+json"
        : "application/json",
      "cache-control": "private, max-age=300",
    });
  });
  return routes;
}
