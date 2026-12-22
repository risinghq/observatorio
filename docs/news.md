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

## From stories to incidents

```sh
bun scripts/incidents.ts --db ~/.local/share/observatorio/news.db
```

`app/scripts/incidents.ts` first sorts the stored stories. One with fewer than
two different crime words is `unrelated` and never reaches a model. The rest
wait in `readings`, and Claude reads them in batches of ten, newest first, on
the subscription `CLAUDE_CONFIG_DIR` names. `--batches` ends the run after that
many batches.

A row of `incidents` is one act or police operation in one story: crime,
outcome, date, place, summary, method and weapon. `incident_groups` holds the
gangs the story names and their role. A missing fact is null, never a guess. Two
stories about the same act give two rows.

More than half of the incidents have no date, because the story never says the
day. A reader of the table orders those by the story's `published` date and says
that it is the publication date.

On zeus it runs as the user service `observatorio-incidents`, from the same
clone. A spent quota pauses it for half an hour.

The prompt forbids names of people, ID numbers, plates and addresses. A role
such as `presunto_autor` is what the press reported, not a finding of guilt.

Only press text goes to the model. Internal documents must never use this path.

## Known gaps

- Expreso and Perú21 refuse automated readers, so they are left out.
- Gestión and Ojo Público put part of their stories behind a login or payment.
- A day of Correo or El Comercio lists about 100 stories, one of Ojo or of a
  Trome section about 15, and one of the Ministerio Público 25. The rest of a
  busy day is missed.
- La República, Andina, América Noticias, Canal N, Panamericana and El Peruano
  list only recent stories. Their history starts when the collector did.
- A story that sums up several captures in passing can yield no incident.
- The text names people as the press published it. The corpus file stays on the
  host that collects it.
