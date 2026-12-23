# Architecture

One Bun process serves the API and the web. Two more fill the news file. They
share it through SQLite in WAL mode and never call each other.

```text
outlets -> collect.ts -> articles -> incidents.ts -> incidents -> acts -> API -> web
SIDPOL, INEI, IGN -> pipelines -> series files ------------------------> API -> web
```

## From a story to a page

1. `app/scripts/collect.ts` lists each outlet's stories and stores their text in
   `articles`. `app/src/news/collector.ts` runs it, `app/src/news/sources.ts`
   describes the outlets and `app/src/news/store.ts` owns the table.
   `app/src/news/pages.ts` keeps each page as the outlet served it.
2. `app/scripts/incidents.ts` sends the crime stories to Claude.
   `app/src/news/incidents.ts` owns the incident tables.
3. `app/src/news/acts.ts` joins the incidents of one crime, resolves its place
   through `app/src/news/places.ts`, and joins the spellings of one group.
   `app/src/news/same-crime.ts` asks Claude which steps belong to one crime, and
   `app/src/news/crime.ts` describes it from them.
4. `app/src/news/acts-api.ts` serves acts, groups and stories.
   `app/src/news/acts-query.ts` turns a page's filters into SQL.
   `app/src/news/acts-export.ts` builds the downloads in a thread of its own, so
   a large one does not stop the other pages, and `app/src/news/acts-sheet.ts`
   lays out the Excel file.
5. `app/web/src` draws them.

[news.md](news.md) holds the rules of steps 1 to 3.

## Data

- **The news file** (`NEWS_DB_PATH`) holds stories, incidents, acts and groups.
- **The pages file** (`PAGES_DB_PATH`) holds the original HTML. It is apart so
  that the news file stays small and quick to search.
- **The accounts file** (`DB_PATH`) holds users, passkeys, sessions and invites.
  `app/src/accounts.ts` owns it.
- **The series** (`SERIES_DIR`) are static JSON files. [series.md](series.md) is
  their contract.

## API

`app/src/api.ts` puts every route under `/api/v1`. `/auth` and `/series` answer
without a session. The rest need one.

| Route                                | Answers                                         |
| ------------------------------------ | ----------------------------------------------- |
| `/me`                                | The user, and whether the app has a login       |
| `/status`                            | How far the news reaches and how much is unread |
| `/places`                            | Names of departments, provinces and districts   |
| `/acts`, `/acts/summary`, `/acts/ID` | Acts, their counts, and one act with its steps  |
| `/acts/brief`                        | The acts a brief tells, with their main sources |
| `/acts.xlsx`                         | The filtered acts as a workbook                 |
| `/acts.zip`                          | That workbook with its stories' original pages  |
| `/groups`, `/groups/ID`              | Groups, and one group's names and look-alikes   |
| `/stories`, `/stories/ID`            | Search, and one story's text                    |
| `/stories/ID/page`                   | The story's original page, as a download        |
| `/users`                             | Accounts, for an admin                          |

`PATCH /groups/ID` joins or hides a group and needs the analyst role.

## Access

An admin creates each account and sends its invite link, which works once and
for seven days. Opening it makes a passkey on that device. `app/src/passkeys.ts`
holds the WebAuthn ceremonies and binds them to `SITE_ORIGIN`. Sessions last 30
days. The accounts file keeps only the SHA-256 of session and invite tokens.

Without `SITE_ORIGIN` there is one admin user and no login. Run it that way only
on your own machine.

## Web

One screen answers who acts, where, when and in what. `explore` lays it out, and
`search` turns what is typed into a filter. Each count of `/acts/summary` leaves
its own filter out, so a chosen crime still shows the others beside it. A narrow
screen shows the filters or the list.

`next` names the districts where more of the same is likeliest: those with most
acts in the last 90 days, under the filters in force. `app/src/news/next.ts`
holds the rule. Each answer also tries the rule on the three months just passed
and says how many acts of the following month it would have placed. It says
nothing of that with fewer than 30 acts. The map there only shows which
districts lie together. A story gives a district at best, never a point.

`brief` makes half a page from the filters, to print or to paste in a document.
It holds counts, the changes and the five acts with the most stories, each with
up to two sources. No model writes it. The writer can take an act out, and `sin`
in the address keeps that. It shows no story's title or address, because they
can name people: a source is its outlet and its day, linked to the story.

`changes.ts` compares the period with as many days just before it, which
`/acts/summary` returns as `before`. It names a crime, a place or a group only
when its count moved by more than twice what chance explains. It compares
nothing when the reader has seen fewer than 80% as many stories of one period as
of the other, because the difference would show the reading and not the crime.
The same holds for the share of acts that the comparison of [news.md](news.md)
has gone through: acts not compared yet may repeat one another.

Later news keeps adding old crimes, so an older period always holds more. Both
periods therefore count with the same time of news after their last day: when
one ends today, the other counts only the acts `told` by its own last day. The
list of those same days can show more.

`app/web/src/router.ts` keeps every filter in the address, so a link reproduces
what its sender saw, and sends the addresses of older versions to their new
place. `app/web/src/api.ts` holds the API's types. The folders `acts`, `groups`,
`stories`, `map` and `auth` hold the parts of each subject.

A component keeps its styles beside it in a CSS module. `styles.css` holds only
the design tokens, element defaults and utilities.
