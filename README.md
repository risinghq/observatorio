# Observatorio

Convierte noticias y documentos en un grafo revisado de actores y vínculos,
junto a las series oficiales de criminalidad. Es una app de TypeScript que corre
en dos lugares con el mismo código y el mismo esquema: como Cloudflare Worker
sobre D1, y como un ejecutable único de Bun sobre un archivo SQLite local.

## Requisitos

- [mise](https://mise.jdx.dev) para las herramientas (`mise install`).
- El CLI corre con Bun; el despliegue en la nube usa Wrangler. Cómo entra el
  primer admin en la nube está en [docs/arquitectura.md](docs/arquitectura.md).

## Correr local

```sh
mise run install        # dependencias de app/ (Bun) y pipelines/ (uv)
cd app
bun src/cli.ts seed     # crea observatorio.db con catálogos y datos sintéticos
bun run dev             # API en http://localhost:3000
bun run build:web && vite dev   # web en http://localhost:5173
```

La API vive bajo `/api/v1`. Con `mise run dev` basta el primer comando para el
API; Vite la usa como proxy en `/api`.

## El ejecutable Base

```sh
cd app
bun run build       # vite build + bun build --compile
./observatorio seed
./observatorio      # sirve API y web en http://localhost:3000
```

Un solo binario; no necesita red ni Docker. `ALLOW_PERSONS=true` habilita nodos
de personas (por defecto desactivado, como en la nube).

## Verificaciones

```sh
mise run check    # typecheck + lint/format + la suite de la API sobre D1 y bun:sqlite
```

## Documentos

- [docs/arquitectura.md](docs/arquitectura.md) — capas y los dos runtimes.
- [docs/series.md](docs/series.md) — las series del mapa: fuentes, archivos y
  cómo reconstruirlas (`mise run series`).
- Catálogos de dominio en [catalogs/](catalogs/).
