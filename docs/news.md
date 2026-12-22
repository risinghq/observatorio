# News corpus

`app/scripts/collect.ts` keeps the full text of the stories Peruvian outlets and
state bodies published since 2025-01-01, in one SQLite file.

```sh
cd app
bun scripts/collect.ts --db ~/.local/share/observatorio/news.db
bun scripts/collect.ts --db ~/.local/share/observatorio/news.db --coverage
```

`--only OUTLET` limits the run, `--once` ends it after one pass and `--every`
sets the minutes between passes. A stopped run continues where it was.

On zeus it runs as the user service `observatorio-news`, from its own clone in
`~/.local/share/observatorio/repo`. `deploy/observatorio-news.service` is the
unit.

## How it reads an outlet

`app/src/news/sources.ts` says how each outlet lists its stories: a page per day
or month, a sitemap, the WordPress API or the gob.pe search. The collector lists
every day since the start, then fetches the stories it has no text for. It asks
each outlet for one page at a time, a second apart. The last two days are listed
again on every pass.

Sports, entertainment, world and opinion sections are never fetched.

An outlet that answers 403 or 429 is asked again after a growing wait. After six
refusals of one page it rests until the next pass.

## What a story's status means

| Status    | Meaning                                                  |
| --------- | -------------------------------------------------------- |
| `listed`  | Found in a listing, text not read yet                    |
| `stored`  | Full text kept, and searchable in `articles_fts`         |
| `empty`   | The page has under 200 characters of text                |
| `gone`    | The outlet removed it                                    |
| `outside` | Published before the start date, so its text is not kept |

## Known gaps

- Expreso and Perú21 refuse automated readers, so they are left out.
- Gestión and Ojo Público put part of their stories behind a login or payment.
- A day of Correo or El Comercio lists about 100 stories, one of Ojo or of a
  Trome section about 15, and one of the Ministerio Público 25. The rest of a
  busy day is missed.
- La República, Andina, América Noticias, Canal N, Panamericana and El Peruano
  list only recent stories. Their history starts when the collector did.
- The text names people as the press published it. The corpus stays on the host
  that collects it.
