# Architecture

One Bun process serves the API and the web. Two more fill the news file. They
share it through SQLite in WAL mode and never call each other.

```text
outlets -> collect.ts -> articles -> incidents.ts -> incidents -> acts -> API -> web
official sources -> pipelines/series -> series files ------------------> API -> web
news file -> pipelines/dataset -> Parquet files -> private Hugging Face dataset
```

## From a story to a page

1. `app/scripts/collect.ts` lists each outlet's stories and stores their text in
   `articles`. `app/src/news/collector.ts` runs it, `app/src/news/sources.ts`
   describes the outlets and `app/src/news/store.ts` owns the table.
   `app/src/news/pages.ts` keeps each page as the outlet served it.
2. `app/scripts/incidents.ts` sends the crime stories to a model.
   `app/src/news/incidents.ts` owns the incident tables, and
   `app/src/news/provider.ts` chooses who answers: Codex, Devin or Claude.
3. `app/src/news/acts.ts` joins the incidents of one crime, resolves its place
   through `app/src/news/places.ts`, and joins the spellings of one group.
   `app/src/news/same-crime.ts` asks a model which steps belong to one crime,
   and `app/src/news/crime.ts` describes it from them.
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
  `app/src/accounts.ts` owns it. `app/src/desk.ts` keeps there what each user
  follows, has seen and chose for a brief.
- **The series** (`SERIES_DIR`) are static JSON files. [series.md](series.md) is
  their contract.

## API

`app/src/api.ts` puts every route under `/api/v1`. `/auth` and `/series` answer
without a session. The rest need one.

| Route                                | Answers                                          |
| ------------------------------------ | ------------------------------------------------ |
| `/me`                                | The user, and whether the app has a login        |
| `/status`                            | How far the news reaches and how much is unread  |
| `/places`                            | Names of departments, provinces and districts    |
| `/acts`, `/acts/summary`, `/acts/ID` | Acts, their counts, and one act with its steps   |
| `/acts/brief`                        | The acts a brief tells, with their main sources  |
| `/acts/deaths?year=YYYY`             | The dead the news tells, by province             |
| `/acts/next`                         | Districts where more is likeliest, and all acts  |
| `/acts/patterns`                     | Victims, hours and kinds of place                |
| `/acts/extortion`                    | Extortion with explosives beside that with shots |
| `/acts.xlsx`                         | The filtered acts as a workbook                  |
| `/acts.zip`                          | That workbook with its stories' original pages   |
| `/companies`                         | Transport companies attacked lately              |
| `/companies/districts`               | Where transport is attacked most in the capital  |
| `/groups`, `/groups/ID`              | Groups, and one group's names and look-alikes    |
| `/groups/trends`                     | New groups, and known ones now and before        |
| `/stories`, `/stories/ID`            | Search, and one story's text                     |
| `/stories/ID/page`                   | The story's original page, as a download         |
| `/desk`                              | What the user follows and chose for a brief      |
| `/desk/new?place=UBIGEO,…`           | What is new in each followed search and the area |
| `/follow-up?place=UBIGEO,…`          | Victims to follow and their days of most care    |
| `/users`                             | Accounts, for an admin                           |

The act routes take the same filters, except `/acts/deaths`. They leave common
crimes out ([news.md](news.md), "Organised crime") unless the filters name a
crime, a group, words or chosen acts (`hechos=1,2,3`), or ask for all with
`todo=1`.

`PATCH /groups/ID` joins or hides a group and needs the analyst role.

## Access

An admin creates each account and sends its invite link, which works once and
for seven days. Opening it makes a passkey on that device. `app/src/passkeys.ts`
holds the WebAuthn ceremonies and binds them to `SITE_ORIGIN`. Sessions last 30
days. The accounts file keeps only the SHA-256 of session and invite tokens.

Without `SITE_ORIGIN` there is one admin user and no login. Run it that way only
on your own machine.

## Web

`shell` holds what every page shares: the five sections, the area and the report
button. The user chooses an area once and `area.ts` keeps it on that device.
Every section starts from it. The report button prints the page on screen, and
each component says under `@media print` what paper leaves out. Paper names no
accused group unless its sources are beside it.

`today` is the first screen. It tells who needs care today, what is new, at what
hours to watch and in which districts, and where extortion reports rise. An
analyst follows a place, a crime, a group, a kind of victim or arms, or a mix of
them, and the screen shows the cases that opened or moved in each since the last
visit. With nothing followed it shows those of the area. The visit ends when the
analyst says so, not when the page loads, so nothing is lost by closing it. An
old crime the press returns to is told last, apart from the new cases.
`app/src/news/whats-new.ts` holds what counts as new.

The 10 districts to watch are live, and only for Lima and Callao
([Districts and hours to watch](news.md#districts-and-hours-to-watch)). The
shares beside them and the hours of the attacks are fixed text from the studies
in [news.md](news.md#hours-of-the-attacks): change `WatchDistricts.tsx` and
`WatchTimes.tsx` when a study is repeated.

`followup` lists the victims attacked or threatened in the last 30 days, each
with its days of most care, because a transport company hit once is likelier to
be hit again soon
([Transport companies attacked](news.md#transport-companies-attacked)). A
company appears by its name. Any other victim appears only as a crime and a
district, without the summary, which can name a shop or a street. It gives no
probability of attack.

`explore` answers who acts, where, when and in what. The list of cases comes
first, and every filter in force is a chip above it. The other filters open
beside the list, or over it on a phone. `search` turns what is typed into a
filter. Each count of `/acts/summary` leaves its own filter out, so a chosen
crime still shows the others beside it. The list of a group holds every case
that names it, and `accused=1` keeps those the press accuses it of.

`acts` shows one case: the attack, how sure it is, whom the press accuses, what
was told when, and the cases like it.

How much crime there is comes from the police reports of [series.md](series.md),
because the press covers a changing share of it. The screen shows them for the
crimes and places both sources have, and calls its own count by month what the
press tells.

`next` names the districts where more of the same is likeliest: those with most
acts in the last 180 days, under the filters in force. `app/src/news/next.ts`
holds the rule, and [news.md](news.md#where-the-next-ones-are-likeliest) the
models it was tried against. Each answer also tries the rule on the three months
just passed and says how many acts of the following month it would have placed.
It says nothing of that with fewer than 30 acts. The map colours every district
by its acts. A story gives a district at best, never a point.

The screen of districts on the rise uses police reports instead, and the browser
works it out from the series files
([Districts on the rise](series.md#districts-on-the-rise)).

`patterns` sets the trade of the victims against the part of the day, and shows
the age and sex of the dead and the kind of place. Each count opens its acts. A
cell gets a border only when it holds far more acts than its row and column
explain. `app/src/news/patterns.ts` holds that test.

It also counts the motives, the vehicles and the number of attackers
([Demands, attackers and motives](news.md#demands-attackers-and-motives)).
Extortions have no motive there, because theirs is the crime itself. For
extortions it gives the median amount demanded and the range of the middle half,
in soles, by how often it is paid. `app/src/news/attack-patterns.ts` holds these
counts and the filters that open them.

`extortion` sets the extortion cases with explosives beside those with shots, by
half-year and department
([Two ways of extorting](news.md#two-ways-of-extorting)). It always counts from
January 2025 and ignores the period on screen, because a short period shows no
change. Cases with both ways, or known only by their year, are left out.
`app/src/news/extortion-ways.ts` holds the counts.

`coverage` sets the dead the news tells beside the two official counts of
homicides, so a place with few acts is not read as a calm one. The places the
news tells least of come first. It compares the news of 2025 with the
committee's 2024, because neither has the other's year whole, and says so.
`app/src/news/deaths.ts` holds which deaths count: an exact day, a murder, and a
massacre once. A place with fewer than 20 official homicides gets no share.

`brief` makes a page to print or to paste in a document, from the acts the user
chose or from the filters. From filters it holds counts, the changes and the
five gravest acts. Each act has up to two sources. No model writes it. The
writer can take an act out, and `sin` in the address keeps that. It shows no
story's title or address, because they can name people: a source is its outlet
and its day, linked to the story.

`changes.ts` compares the period with as many days just before it, which
`/acts/summary` returns as `before`. It names a crime, a place or a group only
when its count moved by more than twice what chance explains. A total that moved
less than that is shown with a note that it may be chance. It compares nothing
when the reader has seen fewer than 80% as many stories of one period as of the
other, because the difference would show the reading and not the crime. The same
holds for the share of acts that the comparison of [news.md](news.md) has gone
through: acts not compared yet may repeat one another.

Later news keeps adding old crimes, so an older period always holds more. Both
periods therefore count with the same time of news after their last day: when
one ends today, the other counts only the acts `told` by its own last day. The
list of those same days can show more.

`app/web/src/router.ts` keeps every filter in the address, so a link reproduces
what its sender saw, and sends the addresses of older versions to their new
place. `app/web/src/api.ts` holds the API's types. The folders `today`,
`followup`, `place`, `acts` and `groups` hold the five sections. `stories`,
`map` and `auth` hold the parts of each subject.

A component keeps its styles beside it in a CSS module. `styles.css` holds only
the design tokens, element defaults and utilities. `parts` holds what several
sections draw with, and [design.md](design.md) says which part and token play
which role.
