# Arquitectura

Una app de TypeScript con un esquema SQLite, servida en dos runtimes.

## Capas

- `app/src/db/schema.ts` — tablas Drizzle: catálogos por dominio (`node_types`,
  `edge_types`, `confidence_levels`), `documents`, `nodes`, `aliases`,
  `node_attributes`, `edges` + `edge_evidence`, `mentions`, `claims`,
  `review_log`, `users`, `layout`. Un hecho (`event`) es un nodo cuyo tipo
  desciende de `event`; no hay tabla de eventos.
- `drizzle-kit generate` produce el SQL en `app/drizzle/*.sql`.
  `app/src/db/migrations.ts` lo aplica con una tabla `_migrations`; las mismas
  sentencias van una por línea porque `D1.exec` separa consultas por líneas.
  `wrangler d1 migrations apply` usa los mismos archivos para D1.
- `app/src/rules.ts` — reglas del grafo: arista con evidencia obligatoria,
  confianza = rango más fuerte de su evidencia, tipos validados subiendo por
  `parent`, alias único por nodo, arista única (source, type, target), y el
  rechazo de personas cuando `ALLOW_PERSONS=false`.
- `app/src/catalogs.ts` — carga `catalogs/<dominio>.yaml`. Un dominio nuevo es
  un archivo nuevo.
- `app/src/api.ts` — API Hono bajo `/api/v1`: `nodes` con filtros, detalle con
  vecindad de 1–2 saltos y documentos tras cada arista, `documents`, `catalogs`,
  `export.zip`, y `POST /nodes` (analista).
- `app/src/auth.ts` — en local el usuario es el admin de configuración; en la
  nube el correo del encabezado `Cf-Access-Authenticated-User-Email` sólo se
  acepta cuando el JWT de Access verifica (`jose`, JWKS del equipo). El rol sale
  de `users`. En la nube no hay alta automática: el primer admin se inserta a
  mano sobre el binding de D1 —
  `wrangler d1 execute DB --remote --command "INSERT INTO users (email, name, role) VALUES ('ana@dominio.pe', 'Ana', 'admin')"`.
- `app/web/` — React + Vite, navegación en español y la lista de nodos.

## Dos runtimes, un adaptador

Todo el código trabaja sobre `D1Database`:

- Nube: `src/worker.ts` usa el binding `DB` real y `ASSETS` para la web.
- Base: `src/local.ts` envuelve `bun:sqlite` con `src/db/bun-d1.ts`
  (`BunSqliteD1`), un adaptador que implementa
  `prepare/bind/all/run/raw/ batch/exec`. `bun build --compile` lo empaqueta con
  la web embebida en `web-assets.generated.ts` y el CLI (`migrate`,
  `catalogs load`, `seed`, `serve` por defecto).

La suite de `app/test` corre la misma API dos veces: sobre `BunSqliteD1` y sobre
un `D1Database` real de Miniflare.

## Despliegue

Cada push a `master` corre `.github/workflows/deploy.yml`: `mise run check`,
`wrangler d1 migrations apply DB --remote` y `wrangler deploy`. El Worker sirve
`observatorio.rising.sh` (dominio propio en `app/wrangler.toml`) sobre la base
D1 `observatorio` y el bucket R2 `observatorio-series`. El workflow lee los
secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` del repositorio.

## Configuración

`src/config.ts` es el único módulo que lee el entorno: `ALLOW_PERSONS`,
`DB_PATH`, `PORT`, `LOCAL_ADMIN_EMAIL`, `CATALOGS_DIR`, `SERIES_DIR`,
`CF_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `CF_CERTS_URL`.

## pipelines/

Proyecto `uv` que arma las series oficiales del mapa con DuckDB: denuncias de
SIDPOL, población del INEI y límites del IGN. Escribe archivos JSON estáticos;
la app los sirve en `/api/v1/series/:name` desde R2 (`SERIES`) en la nube o
desde `SERIES_DIR` en la Base. Fuentes, contrato y reconstrucción en
[series.md](series.md).
