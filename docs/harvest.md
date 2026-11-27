# News harvest

The harvest reads Peruvian outlets' feeds and picks each domain's stories. A
machine pass turns their claims into unreviewed facts at the weakest confidence,
and an analyst validates or discards them.
[Review](review.md#hechos-sin-revisar) gives the rules.

## Flow

1. `app/scripts/harvest.ts` asks the API for the active sources and reads their
   feeds. The `sources` table holds them; an admin keeps them on the Fuentes tab
   of Gestión.
2. A story goes to a domain when its title or summary names a keyword from
   `harvest.keywords` in `catalogs/<domain>.yaml`. Two `harvest.exclude` terms
   rule it out. Each matching domain receives a separate extraction.
3. The API answers which story and domain pairs it already processed, and which
   documents review deleted. The 40 newest stories with an unprocessed matching
   domain go on.
4. The script fetches each story and keeps its paragraphs. A tagger reads it
   with the domain's instructions. It returns whether the story is relevant, a
   summary in its own words, the mentions with a proposed type, and the claims
   with a confidence.
5. A story outside a domain is recorded as skipped for that domain. Relevant
   extractions go to `POST /api/v1/harvest/documents`. One document holds the
   source; each domain has its own review proposals.
6. The API runs the machine pass on the stored story and answers with its
   counts: `linked`, `created`, `facts` and `left`. A failed pass leaves the
   story stored with its proposals in review.

The story's text is not stored. Only the link, the model's summary and short
quotes as evidence are kept. Only public news goes to a tagger; a closed CSV
never passes through the harvest.

## Taggers

`--tagger` picks who reads the stories:

- `sonnet`, the default, runs one Claude Code session per story on the
  subscription of the account `CLAUDE_CONFIG_DIR` names. The session has no
  tools, MCP servers or settings, and answers to the extraction's JSON Schema.
  This is for bulk runs from a workstation. `CLAUDE_BIN` names the `claude`
  binary when it is not on `PATH`.
- `deepseek` calls DeepSeek's API in JSON mode. It is the tagger for live
  harvesting once the harvest runs unattended.
- `swe` runs the free Devin SWE model through the `devin` CLI with every tool
  denied; `OBSERVATORIO_DEVIN_HOME` picks the account (XDG_DATA_HOME), and
  `DEVIN_BIN` names the binary. The free model's rate limit is per account and
  usually resets within a minute. A call waits out a reset of up to 10 minutes
  and retries, up to five times; a longer one fails the call.

`--model` overrides the model: `sonnet` and `deepseek-v4-pro` by default.

## Running it

An operator runs it by hand from a checkout. It needs the API token, and the
DeepSeek key for that tagger, each in an environment variable or a file:

| Key                           | Variable           | File                                   |
| ----------------------------- | ------------------ | -------------------------------------- |
| The API token (Worker secret) | `HARVEST_TOKEN`    | `~/.config/observatorio/harvest.token` |
| The DeepSeek API key          | `DEEPSEEK_API_KEY` | `~/.config/observatorio/deepseek.key`  |

```sh
cd app
bun run harvest --dry-run --limit 3   # prints what it would send, writes nothing; still needs the token
bun run harvest                       # up to 40 new stories, Sonnet
bun run harvest --limit 500 --concurrency 8
bun run harvest --backfill --limit 1000   # also the outlets' news sitemaps
bun run harvest --tagger deepseek --model deepseek-flash
```

A failed story is not recorded, so the next run tries it again. A run ends with
its counts and the tokens the tagger spent, as its API reported them. Five
failures in a row stop the run with exit code 2. That is what a subscription
past its usage limit looks like, so a long `--from` run is rerun once the window
resets, and it resumes where it stopped.

Stories stored before the machine pass existed, or ones whose pass failed, are
resolved with `POST /api/v1/harvest/resolve` and the same token. The body is
`{domain, after, limit}`: `limit` is at most 50, and `after` is the cursor the
previous call returned as `next`. Repeat until `documents` is 0. A claim the
pass cannot place stays in review and does not stall the cursor.

## Archives

`--from YYYY-MM` reads the outlets' monthly archives instead of their feeds,
from `--to` (the current month by default) back to `--from`. The archives are
fixed in `app/scripts/harvest/archives.ts`, not in the `sources` table, because
each one is a URL pattern per month:

- Infobae: one sitemap per day for the whole site,
  `https://www.infobae.com/arc/outboundfeeds/sitemap/YYYY-MM-DD/`, filtered to
  `/peru/`. A story is listed again on the day it changed, so the date in its
  URL decides its month.
- Exitosa: `https://www.exitosanoticias.pe/sitemapNoticias{YYYYMM}.xml`, about
  2,000 stories a month back to at least 2019-01.

The other outlets' sitemaps list the last days only; dated sitemap paths
answered 404 on 2026-11-25. An archive entry carries only its URL, so the
keyword filter reads the slug as the title. Before tagging, the page's
`og:title`, `og:description` and `article:published_time` replace it.

The run goes month by month, newest first. `--limit` caps the stories for the
whole run. A story it finished is known to the API, so a stopped run resumes
when it is started again with the same range. March 2024 listed 5,651 stories,
and 714 named a domain's keyword.

```sh
bun run harvest --from 2024-01 --to 2026-11 --limit 2000 --concurrency 8
```

`OBSERVATORIO_URL` points it at another deployment. The script fetches with a
browser User-Agent because some outlets refuse a bot's.

The API keeps a story's mentions only when the domain's catalog is in the
database. The deploy writes `catalogs/*.yaml` to D1 on every push to `master`.

## Dedupe

The machine pass links a mention to a node only by exact name or alias, so a
paraphrase makes a second node.
`bun scripts/dedupe.ts [--dry-run] [--limit N] [--concurrency 4]` merges the
nodes that name one real-world entity.

It pages every node through `GET /api/v1/harvest/nodes` (an id cursor, with
aliases and edge counts) and blocks them into candidate groups in code. A group
holds nodes of one type, or an `event` node with nodes of a child type. Two
event names with a day or month need dates within a week and a shared rare
token. Two event names with only a year, or no date, need half their words in
common and a shared rare token, and never pair across different years. A dated
and an undated event never pair: the dated ones chain within each week, and one
bridge would join that chain to every undated event. The free Devin SWE model
judges each group, with every tool denied, as the `swe` tagger does:
`OBSERVATORIO_DEVIN_HOME` picks the account and `--model` overrides
`swe-2-1-medium`.

Each verdict merges into the node with the most specific type, then the most
edges, then the lowest id, through `POST /api/v1/harvest/merge`. `mergeNodes`
keeps each merged name as an alias of the survivor, so a later mention with that
name links to it. Two specific event types, such as a kidnapping and a homicide
of one incident, never merge. Pairs the judge leaves apart go to
`POST /api/v1/harvest/distinct` and are not proposed again. Five judge failures
in a row stop the run with exit code 2, like the harvest.

## Changing what is harvested

- A domain is harvested when its catalog has a `harvest` section. `description`
  guides the model. `keywords` and `exclude` are word starts in lowercase
  without accents.
- An admin adds a feed on the Fuentes tab of Gestión, or pauses one that stops
  answering. Public RSS and Atom feeds work, and so do Google News sitemaps. A
  source marked as a sitemap is read only with `--backfill`; sitemaps reach a
  few days to a week further back than the feeds. Migration `0005_sources.sql`
  seeded the feeds that answered on 2026-11-24. Perú21 refuses scripted reads,
  and Ojo Público and Canal N publish no feed. Exitosa has no feed either, so
  its news sitemap is read on every run (`0008_exitosa_source.sql`).
- The harvest decodes each page in the charset its `Content-Type` names. Exitosa
  serves its articles in ISO-8859-1.
