# Architecture

A TypeScript app with a SQLite schema, served on two runtimes.

## Layers

- `app/src/db/schema.ts` — Drizzle tables: the shared `node_types`, the
  per-domain catalogs (`domain_node_types`, `edge_types`, `confidence_levels`,
  `views`), `documents`, `nodes`, `aliases`, `node_attributes`, `edges` +
  `edge_evidence`, `mentions`, `claims`, `document_domains`, `harvest_outcomes`,
  `document_exclusions`, `harvest_skips`, `sources`, `review_log`, `users`,
  `sessions`, `invites`, `passkeys`, `challenges`, `layout`. A fact (`event`) is
  a node whose type descends from `event`; there is no events table. A node has
  a type and no domain, so one entity is one node across every domain. A node is
  in a domain when an edge of that domain touches it, or when a mention of that
  domain links to it; a mention without its own domain takes its document's.
  `app/src/node-domains.ts` holds that rule. A node in no domain is listed only
  without a domain filter.
- `drizzle-kit generate` produces the SQL in `app/drizzle/*.sql`.
  `app/src/db/migrations.ts` applies it via a `_migrations` table; statements go
  one per line because `D1.exec` splits queries by lines.
  `wrangler d1 migrations apply` uses the same files for D1.
- `app/src/rules.ts` — graph rules: an edge needs evidence, its confidence is
  the strongest rank of its evidence, types validated up the `parent` chain,
  alias unique per node, edge unique by (source, type, target), persons rejected
  when `ALLOW_PERSONS=false`, and document refs in `document_exclusions` refused
  on re-ingest.
- `app/src/catalogs.ts` — loads `catalogs/types.yaml` and
  `catalogs/<domain>.yaml`. `types.yaml` defines every node type once: its
  Spanish `name`, prefix, colour, `parent` and whether it is a person. A domain
  catalog lists the type codes it extracts and draws, and defines its own edge
  types and confidence levels. A new domain is a new file and needs no code
  change: the domain, each edge type and confidence level carry the Spanish
  `name` the web and the export show. An edge or level code that two catalogs
  share must carry the same name in both; embedding refuses a conflict.
  `app/scripts/embed.ts` writes the files and their names into
  `app/src/catalogs.generated.ts`, and a test fails when that module is stale.
  An edge type with `period: true` takes `valid_from`/`valid_to` on review. A
  domain's `views:` list holds its saved views, one per UBA: a code, a Spanish
  name and description, and an optional `series`, the SIDPOL modality that
  counts the same crime. `series` is spelled as `name` in the map's
  `sidpol.json` index ([series.md](series.md)).
- `app/src/views.ts` — `/api/v1/views`: the saved views, and
  `/views/:domain/:code`, a view's summary computed on request. The summary
  holds the domain's stories and those awaiting review, its nodes and reviewed
  edges, stories per week (the last 12 weeks that have any), facts per event
  type, the 8 most connected non-event nodes, and the 6 newest stories.
- `app/src/review.ts` — the review workflow: queue queries, mention link /
  create-node / discard, claim confirm (both mentions linked, edge create or
  reuse plus evidence), the machine pass that files a harvested story's claims
  as unreviewed evidence, evidence validate and reject, node merge (edges,
  aliases, attributes move to the survivor), document delete (cascades to
  mentions and claims, drops unreviewed evidence and edges it leaves empty,
  unlinks the rest, records the ref), and closed-CSV upload. Every action writes
  `review_log` with the acting user.
- `app/src/review-api.ts` — the `/api/v1/review/*` routes: queues for the
  reader, writes for `analyst`, merges and evidence-backed deletes for
  `supervisor`.
- `app/src/harvest.ts` — `/api/v1/harvest/*`, the door the news harvest script
  writes through (bearer `HARVEST_TOKEN`; without it the routes answer 404). A
  harvested document arrives with its mentions and claims. The API drops types
  the catalog lacks, persons when `ALLOW_PERSONS=false`, and claims that break
  an edge type's source and target rules, then runs the machine pass; its
  evidence stays unreviewed until an analyst validates it.
  `POST /harvest/resolve` runs the pass over stored stories with a cursor.
  `GET /harvest/sources` gives the script the active feeds, and the sitemaps too
  with `?backfill=1`. [harvest.md](harvest.md) covers the harvest.
- `app/src/sources.ts` — `/api/v1/sources`: the outlets' feeds and sitemaps the
  harvest reads, each with its stored documents and latest date. Any member
  reads the list; an admin adds a source or pauses one, and each change writes
  `review_log`.
- `app/src/graph.ts` — the filtered graph and footer stats for the Red page.
- `app/src/layout.ts` — pure-JS layout compute: graphology ForceAtlas2 with
  deterministic seeding, Louvain communities, degree and betweenness, stored in
  `layout`. Runs identically on both runtimes.
- `app/src/api.ts` — Hono API under `/api/v1`: `nodes` with filters (name and
  alias search), detail with a 1–2 hop neighbourhood and documents behind each
  edge, `documents`, `catalogs`, `graph`, `stats`, `export.zip`, `export.xlsx`,
  `POST /nodes` (analyst), `POST /layout/recompute` (admin).
- `app/src/network-sheet.ts` — `export.xlsx`: the network as one workbook for
  Excel readers, each evidence row marked «Revisado» or not. Sheets Relaciones,
  Evidencia, Nodos and Fuentes name every node and use the catalog names that
  `app/src/labels.ts` exposes, with no ids. A relation's confidence is its
  strongest evidence. `export.zip` stays the raw per-table CSV dump.
- `app/src/xlsx.ts` — a minimal Office Open XML writer over fflate. Text goes in
  as inline strings, which spreadsheets never evaluate as formulas.
- `app/src/auth.ts` — locally there is no login: the user is the configured
  admin. In the cloud the user comes from the `__Host-sesion` session cookie and
  the role from `users`.
- `app/src/accounts.ts` — accounts that sign in with a passkey, with no password
  and no outside service. Nobody signs up alone: an admin creates the account in
  Gestión and sends the link the API returns (`/#clave=…`, valid 7 days and
  once). Opening the link makes a passkey on that device and signs in. A new
  link adds a passkey on another device; "Quitar acceso" deletes the person's
  passkeys, links and sessions. `sessions` and `invites` keep only the SHA-256
  of their token (`app/src/secrets.ts`). A session lasts 30 days. The first
  admin comes from `bun run invite ana@dominio.pe admin` in `app/`, with
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment; it
  prints the link.
- `app/src/passkeys.ts` — the WebAuthn ceremonies through
  `@simplewebauthn/server`. The relying party is the origin the request came to.
  Passkeys are discoverable, so sign-in asks for no email. Each challenge lives
  5 minutes in `challenges` and is answered once.
- `app/src/account-api.ts` — `/auth` (make a passkey from a link, sign in with a
  passkey, sign out) and `/users` (admin only).
- `app/web/` — React + Vite, Spanish UI: the sign-in gate, the Vistas page (the
  default: one tab per saved view, its figures and charts beside the national
  SIDPOL series, with buttons that open Red on the domain and Mapa on the
  modality), the Revisión page (four review queues), the Red page (a sigma.js
  network; edges are drawn on a plain canvas layer so confidence can drive
  solid, dashed and dotted styles), the Mapa page (the official series by
  district) and Gestión: the published catalogs, the harvest's sources, and the
  people list for a cloud admin.

## Two runtimes, one adapter

All code works over `D1Database`:

- Cloud: `src/worker.ts` uses the real `DB` binding and `ASSETS` for the web.
- Base: `src/local.ts` wraps `bun:sqlite` with `src/db/bun-d1.ts`
  (`BunSqliteD1`), an adapter implementing
  `prepare/bind/all/run/raw/batch/exec`. `bun build --compile` packages it with
  the web embedded in `web-assets.generated.ts` and the CLI (`migrate`,
  `catalogs load`, `seed`, `serve` by default).

The `app/test` suite runs the same API twice under `bun test`: over
`BunSqliteD1` and over a real `D1Database` from Miniflare. The `app/web/test`
suite runs the web pages under Vitest in headless Chromium, on the Vite config
the build uses.

## Deploy

Every push to `master` runs `.github/workflows/deploy.yml`: `mise run check`,
`wrangler d1 migrations apply DB --remote`, the catalog upserts that
`app/scripts/catalogs-sql.ts` prints from `catalogs/*.yaml`, and
`wrangler deploy`. The Worker serves `observatorio.rising.sh` (custom domain in
`app/wrangler.toml`) over the D1 database `observatorio` and the R2 bucket
`observatorio-series`. The workflow reads the `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` secrets from the repository.

## Configuration

`src/config.ts` is the only module that reads the environment: `ALLOW_PERSONS`,
`DB_PATH`, `PORT`, `LOCAL_ADMIN_EMAIL`, `CATALOGS_DIR`, `SERIES_DIR`,
`HARVEST_TOKEN`.

## pipelines/

`uv` project that builds the map's official series with DuckDB: SIDPOL
denuncias, INEI population and IGN boundaries. It writes static JSON files; the
app serves them at `/api/v1/series/:name` from R2 (`SERIES`) in the cloud or
from `SERIES_DIR` on the Base. Sources, contract and rebuild steps in
[series.md](series.md).
