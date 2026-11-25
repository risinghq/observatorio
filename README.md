# Observatorio

Observatorio turns news and documents into a reviewed graph of actors and links,
next to the official crime series. It is one TypeScript app that runs in two
places with the same code and schema: as a Cloudflare Worker on D1, and as a
single Bun executable on a local SQLite file.

## Requirements

- [mise](https://mise.jdx.dev) installs the tools (`mise install`).
- The CLI runs on Bun, and the cloud deploy uses Wrangler.
  [docs/architecture.md](docs/architecture.md) explains how the first cloud
  admin signs in.

## Run locally

```sh
mise run install        # dependencies for app/ (Bun) and pipelines/ (uv)
cd app
bun src/cli.ts seed     # creates observatorio.db with catalogs and synthetic data
bun run dev             # API at http://localhost:3000
bun run build:web && vite dev   # web at http://localhost:5173
```

The API lives under `/api/v1`. Vite proxies `/api` to it, so `mise run dev`
needs only the first command for the API.

## The Base executable

```sh
cd app
bun run build       # vite build + bun build --compile
./observatorio seed
./observatorio      # serves the API and web at http://localhost:3000
```

It is a single binary that needs no network and no Docker. `ALLOW_PERSONS=true`
enables person nodes. They are off by default, as in the cloud.

## Checks

```sh
mise run check    # typecheck + lint/format + the API suite on D1 and bun:sqlite
```

## Documents

- [docs/architecture.md](docs/architecture.md): layers and the two runtimes.
- [docs/review.md](docs/review.md): the analyst guide to the review page.
- [docs/harvest.md](docs/harvest.md): how news reaches review.
- [docs/series.md](docs/series.md): the map's series, with their sources, files
  and rebuild steps (`mise run series`).
- [docs/sources.md](docs/sources.md): how a source is found and judged, the
  sources in use, the candidates and the ones turned down.
- [catalogs/](catalogs/): the domain catalogs.
