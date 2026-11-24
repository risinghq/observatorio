# Architecture

A TypeScript app with a SQLite schema, served on two runtimes.

## Layers

- `app/src/db/schema.ts` — Drizzle tables: per-domain catalogs (`node_types`,
  `edge_types`, `confidence_levels`), `documents`, `nodes`, `aliases`,
  `node_attributes`, `edges` + `edge_evidence`, `mentions`, `claims`,
  `document_exclusions`, `review_log`, `users`, `layout`. A fact (`event`) is a
  node whose type descends from `event`; there is no events table.
- `drizzle-kit generate` produces the SQL in `app/drizzle/*.sql`.
  `app/src/db/migrations.ts` applies it via a `_migrations` table; statements go
  one per line because `D1.exec` splits queries by lines.
  `wrangler d1 migrations apply` uses the same files for D1.
- `app/src/rules.ts` — graph rules: an edge needs evidence, its confidence is
  the strongest rank of its evidence, types validated up the `parent` chain,
  alias unique per node, edge unique by (source, type, target), persons rejected
  when `ALLOW_PERSONS=false`, and document refs in `document_exclusions` refused
  on re-ingest.
- `app/src/catalogs.ts` — loads `catalogs/<domain>.yaml`. A new domain is a new
  file. An edge type with `period: true` takes `valid_from`/`valid_to` on
  review.
- `app/src/review.ts` — the review workflow: queue queries, mention link /
  create-node / discard, claim confirm (both mentions linked, edge create or
  reuse plus evidence), node merge (edges, aliases, attributes move to the
  survivor), document delete (cascades to mentions and claims, unlinks evidence,
  records the ref), and closed-CSV upload. Every action writes `review_log` with
  the acting user.
- `app/src/review-api.ts` — the `/api/v1/review/*` routes: queues for the
  reader, writes for `analyst`, merges and evidence-backed deletes for
  `supervisor`.
- `app/src/model.ts` — the boundary any model provider call goes through. A
  restricted document never reaches a hosted provider.
- `app/src/graph.ts` — the filtered graph and footer stats for the Red page.
- `app/src/layout.ts` — pure-JS layout compute: graphology ForceAtlas2 with
  deterministic seeding, Louvain communities, degree and betweenness, stored in
  `layout`. Runs identically on both runtimes.
- `app/src/api.ts` — Hono API under `/api/v1`: `nodes` with filters (name and
  alias search), detail with a 1–2 hop neighbourhood and documents behind each
  edge, `documents`, `catalogs`, `graph`, `stats`, `export.zip`, `POST /nodes`
  (analyst), `POST /layout/recompute` (admin).
- `app/src/auth.ts` — locally the user is the configured admin; in the cloud the
  `Cf-Access-Authenticated-User-Email` header is accepted only when the Access
  JWT verifies (`jose`, team JWKS). The role comes from `users`. In the cloud
  there is no auto-provision: the first admin is inserted by hand on the D1
  binding —
  `wrangler d1 execute DB --remote --command "INSERT INTO users (email, name, role) VALUES ('ana@dominio.pe', 'Ana', 'admin')"`.
- `app/web/` — React + Vite, Spanish UI: the Revisión page (four review queues)
  and the Red page (a sigma.js network; edges are drawn on a plain canvas layer
  so confidence can drive solid, dashed and dotted styles).

## Two runtimes, one adapter

All code works over `D1Database`:

- Cloud: `src/worker.ts` uses the real `DB` binding and `ASSETS` for the web.
- Base: `src/local.ts` wraps `bun:sqlite` with `src/db/bun-d1.ts`
  (`BunSqliteD1`), an adapter implementing
  `prepare/bind/all/run/raw/batch/exec`. `bun build --compile` packages it with
  the web embedded in `web-assets.generated.ts` and the CLI (`migrate`,
  `catalogs load`, `seed`, `serve` by default).

The `app/test` suite runs the same API twice: over `BunSqliteD1` and over a real
`D1Database` from Miniflare.

## Deploy

Every push to `master` runs `.github/workflows/deploy.yml`: `mise run check`,
`wrangler d1 migrations apply DB --remote` and `wrangler deploy`. The Worker
serves `observatorio.rising.sh` (custom domain in `app/wrangler.toml`) over the
D1 database `observatorio` and the R2 bucket `observatorio-series`. The workflow
reads the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets from the
repository.

## Configuration

`src/config.ts` is the only module that reads the environment: `ALLOW_PERSONS`,
`DB_PATH`, `PORT`, `LOCAL_ADMIN_EMAIL`, `CATALOGS_DIR`, `SERIES_DIR`,
`CF_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `CF_CERTS_URL`.

## pipelines/

`uv` project that builds the map's official series with DuckDB: SIDPOL
denuncias, INEI population and IGN boundaries. It writes static JSON files; the
app serves them at `/api/v1/series/:name` from R2 (`SERIES`) in the cloud or
from `SERIES_DIR` on the Base. Sources, contract and rebuild steps in
[series.md](series.md).
