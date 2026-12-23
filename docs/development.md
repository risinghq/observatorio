# Development

[mise](https://mise.jdx.dev) installs the tools and names the tasks.

| Command              | What it does                                        |
| -------------------- | --------------------------------------------------- |
| `mise run install`   | Installs the app, the pipelines and a test browser  |
| `mise run check`     | Typecheck, lint, format check and every test        |
| `mise run fix`       | Formats the repository                              |
| `mise run build`     | Builds the web into `app/web/dist`                  |
| `mise run dev`       | Serves the API and the built web on port 3000       |
| `cd app && bun vite` | Serves the web with live reload, over the API above |
| `mise run series`    | Builds the crime report files into `app/series`     |

`app/test` runs under `bun test`, because `bun:sqlite` exists only in Bun.
`app/web/test` runs under Vitest in headless Chromium.

## Settings

`app/src/config.ts` reads the server's environment.

| Variable            | Default                    | What it sets                                  |
| ------------------- | -------------------------- | --------------------------------------------- |
| `SITE_ORIGIN`       | none                       | The public address. Setting it turns login on |
| `DB_PATH`           | `observatorio.db`          | The accounts file                             |
| `NEWS_DB_PATH`      | `news.db`                  | The news file                                 |
| `PAGES_DB_PATH`     | `pages.db`                 | The outlets' original pages                   |
| `SERIES_DIR`        | `series`                   | The folder of crime report files              |
| `HOST`, `PORT`      | `127.0.0.1`, `3000`        | Where the server listens                      |
| `LOCAL_ADMIN_EMAIL` | `admin@observatorio.local` | The only user when there is no login          |

Paths are relative to `app/`.
