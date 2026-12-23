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

One screen shows who acts, where, when and in what. The search box takes a
group, a place, a crime or any words of the news. Every count on the screen is a
filter, and the address keeps them all. The acts it leaves download as an Excel
file. An analyst joins two spellings of one group.

**Denuncias oficiales**, in the menu, shades police reports by district. It is
public without a login.

## Documents

- [docs/architecture.md](docs/architecture.md): the path from a story to a page,
  and the module that owns each step.
- [docs/news.md](docs/news.md): the collector, the reader and the acts.
- [docs/series.md](docs/series.md): the files behind Denuncias oficiales.
- [docs/sources.md](docs/sources.md): how a source is judged, and the sources in
  use.
- [docs/deploy.md](docs/deploy.md): the services, access and backups.
- [docs/development.md](docs/development.md): commands, checks and settings.
