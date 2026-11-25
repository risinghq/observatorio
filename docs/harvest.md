# News harvest

The harvest reads Peruvian outlets' feeds and picks each domain's stories. It
leaves their mentions and claims in review. Nothing enters the graph until an
analyst confirms it.

## Flow

1. `app/scripts/harvest.ts` reads the feeds listed in
   `app/scripts/harvest/feeds.ts`.
2. A story goes to a domain when its title or summary names a keyword from
   `harvest.keywords` in `catalogs/<domain>.yaml`. Two `harvest.exclude` terms
   rule it out. When several domains match, the one with the most keywords wins.
3. The API answers which refs it already knows: stored documents, stories the
   harvest skipped, and documents deleted in review. The 40 newest new stories
   go on.
4. The script fetches each story and keeps its paragraphs. DeepSeek
   (`deepseek-v4-pro` by default) reads it with the domain's instructions. It
   returns whether the story is relevant, a summary in its own words, the
   mentions with a proposed type, and the claims with a confidence.
5. A story outside the domain goes into `harvest_skips` and is not read again.
   The others go to `POST /api/v1/harvest/documents`.

The story's text is not stored. Only the link, the model's summary and short
quotes as evidence are kept. Only public news goes to DeepSeek; a closed CSV
never passes through the harvest.

## Running it

An operator runs it by hand from a checkout. It needs two keys, each in an
environment variable or a file:

| Key                           | Variable           | File                                   |
| ----------------------------- | ------------------ | -------------------------------------- |
| The API token (Worker secret) | `HARVEST_TOKEN`    | `~/.config/observatorio/harvest.token` |
| The DeepSeek API key          | `DEEPSEEK_API_KEY` | `~/.config/observatorio/deepseek.key`  |

```sh
cd app
bun run harvest --dry-run --limit 3   # prints what it would send, writes nothing
bun run harvest                       # up to 40 new stories
bun run harvest --model deepseek-flash --concurrency 5
```

`OBSERVATORIO_URL` points it at another deployment.

## Changing what is harvested

- A domain is harvested when its catalog has a `harvest` section. `description`
  guides the model. `keywords` and `exclude` are word starts in lowercase
  without accents.
- A new outlet is one entry in `SOURCES`. Only public RSS or Atom feeds work.
