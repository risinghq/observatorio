# Observatorio

Observatorio reads the Peruvian press and shows which criminal groups act, where
and with which crimes. It keeps the full text of the stories published since
2025-01-01, turns them into dated and placed acts, and sets them next to the
official crime reports by district.

A group's role in an act is what the press reported, not a finding of guilt.

```sh
mise install && mise run install
cd app
bun scripts/collect.ts --only "Canal N" --once
bun run build && bun run dev      # http://localhost:3000
```

- **Grupos**: every group the press names, with its acts, places, crimes and the
  groups it appears with. An analyst joins two spellings of one group.
- **Hechos**: acts on a map and in a list, filtered by crime, place, period and
  group. The list downloads as an Excel file.
- **Buscar**: full-text search over the stories.
- **Denuncias**: police reports by district, public without a login.

## Documents

- [docs/architecture.md](docs/architecture.md): the path from a story to a page,
  and the module that owns each step.
- [docs/news.md](docs/news.md): the collector, the reader and the acts.
- [docs/series.md](docs/series.md): the files behind Denuncias.
- [docs/sources.md](docs/sources.md): how a source is judged, and the sources in
  use.
- [docs/deploy.md](docs/deploy.md): the services, access and backups.
- [docs/development.md](docs/development.md): commands, checks and settings.
