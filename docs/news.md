# News corpus

`app/scripts/collect.ts` keeps the full text of the stories Peruvian outlets and
state bodies published since 2025-01-01, in one SQLite file.

```sh
cd app
bun scripts/collect.ts --db ~/.local/share/observatorio/news.db \
  --pages ~/.local/share/observatorio/pages.db
bun scripts/collect.ts --db ~/.local/share/observatorio/news.db --coverage
```

`--only OUTLET` limits the run, `--once` ends it after one pass and `--every`
sets the minutes between passes. A stopped run continues where it was.

The host runs it as the service `observatorio-news` ([deploy.md](deploy.md)).

## How it reads an outlet

`app/src/news/sources.ts` says how each outlet lists its stories: a page per day
or month, a sitemap, the WordPress API or the gob.pe search. The collector lists
every day since the start, then fetches the stories it has no text for, newest
first. It asks each outlet for one page a second, and Infobae and Correo for
two, with up to three requests open at once. A pass fetches up to 1,000 stories,
so a long history does not hold back today's news. The last two days are listed
again on every pass.

Sports, entertainment, world and opinion sections are never fetched. A WordPress
outlet can also name the ids of sections to leave out, such as legal notices, or
the only ones to read. `/wp-json/wp/v2/categories` on its site lists them.

Intruders publish casino advertising on some WordPress outlets. On Ahora and
Diario Hechicera they open new sections, so the collector reads only the news
ones. On Cutivalú they used one account, which the collector leaves out. On
every WordPress outlet a story that is not in Spanish is never stored. A story
the outlet files outside its news sections is lost with the advertising.

A page that fails is tried three times, then up to three more times a day apart.

### Local outlets

National papers tell few crimes of the smaller departments, so these have an
outlet of their own:

| Department    | Outlets                                                   |
| ------------- | --------------------------------------------------------- |
| Amazonas      | Reina de la Selva, Sqala (since June 2025, also Jaén)     |
| Áncash        | Huaraz Noticias (the highlands), Diario de Chimbote       |
| Apurímac      | Expresión, Radio Titanka (Andahuaylas)                    |
| Arequipa      | El Pueblo, El Búho                                        |
| Ayacucho      | Jornada                                                   |
| Cajamarca     | Radio Marañón (Jaén), Radio Agricultura (the city)        |
| Cusco         | La Última, Diario del Cusco, El Tiempo de Cusco           |
| Huánuco       | Tu Diario                                                 |
| Ica           | La Opinión                                                |
| Junín         | HyTimes, and Primicia for Huancavelica, Huánuco and Pasco |
| Lambayeque    | Chiclayo en Línea, La Industria de Chiclayo               |
| Loreto        | La Región                                                 |
| Madre de Dios | Radio Madre de Dios                                       |
| Moquegua      | Prensa Regional                                           |
| Pasco         | Pasco 4380                                                |
| Puno          | Los Andes, Sin Fronteras, Pachamama Radio, El Objetivo    |
| San Martín    | Voces, Amanecer, Televisión Tarapoto, VIA Televisión      |
| Tumbes        | Hechicera, and Diario Hechicera for its site until 2026   |
| Ucayali       | Gaceta Ucayalina, Ahora, Zona Pucallpa, La Voz Ucayalina  |

The courts of Cajamarca, Huánuco, La Libertad and Piura publish their sentences
on gob.pe. Radio Agricultura tells few crimes, so the city of Cajamarca stays
thin, and Huancavelica has only Primicia. HyTimes, Pachamama Radio and El
Objetivo also republish a network of regional papers in a section of its own,
which the collector leaves out. La Industria de Chiclayo lists only what its
front page shows, and Radio Titanka serves no story from before October 2026.
Ahora published few stories from May 2025 to March 2026, and Zona Pucallpa
publishes about one a month in 2026, so Ucayali is thin in those months. La Voz
Ucayalina's site has about 60 stories since August 2025, most of them long
investigations.

### Stories an outlet no longer lists

Some outlets list only their last stories, or only part of a busy day. When no
listed story is pending, the collector goes further back, newest first. The text
always comes from the outlet itself.

| Route               | Outlets                                                                    |
| ------------------- | -------------------------------------------------------------------------- |
| Story number        | Andina, El Peruano, América Noticias, Canal N, Panamericana, Radio Titanka |
| The outlet's search | Trome and Ojo                                                              |
| The Wayback Machine | La República                                                               |

- **Story number.** The outlet finds a story by its number, so the collector
  asks for every number since January 2025, 1,000 in a pass. A number that gives
  a server error is asked for twice more. El Peruano gives one for most numbers
  it never used, so a hundred with many errors still counts as read when a story
  found in it opens again. If none does, the outlet is down and the hundred is
  read again on the next pass.
- **The outlet's search.** The collector reads the results of ten crime words,
  newest first, until they are older than January 2025.
- **The Wayback Machine.** Its index gives the addresses of each month's
  stories. A month is searched a week after it ends. A search that fails is
  repeated on a later pass.

Panamericana's pages declare wrong dates, so the collector takes the date the
page shows. A story that shows none takes the date of the number before it.
Radio Titanka declares only when a story last changed, and La Industria de
Chiclayo gives the time in the address, so the collector takes those.

El Comercio and Correo have the same search as Trome, but ask programs not to
use it. The collector reads only their day archive and their sitemap. The older
stories their search finds are listed once, through a person's browser.

An outlet that answers 403 or 429 is asked again after a growing wait. After six
refusals of one page it rests until the next pass.

## The original pages

`--pages` names the file that keeps each stored story's page, byte for byte,
with the time of the copy and its SHA-256. A story read from the WordPress API,
or stored before pages were kept, has only its text. When it has crime words,
the collector asks for its page too, up to 250 in a pass.

An analyst downloads one page from its story, or a ZIP from Descargar: the Excel
file and up to 5,000 pages, which its sheet "Noticias" links. A page opens
offline with its text, but its images and styles stay on the outlet's site.

## Facebook posts

Some local outlets publish only on Facebook. `scripts/import-posts.ts` stores
their posts as stories, from a folder that holds `PAGE/POST/post.json`:

```sh
cd app
bun scripts/import-posts.ts --db ~/.local/share/observatorio/news.db \
  --pages ~/.local/share/observatorio/pages.db \
  --posts ~/.local/share/observatorio/posts
```

- The outlet is the page's name with "(Facebook)", and the title is the first
  line with words besides its tags.
- The text is the post's, then that of the post it passes on, then the captions
  of its videos. Letters styled as bold become ordinary ones, so a search finds
  them.
- `post.json` is kept as the story's original page. The images and videos stay
  in the folder, beside it. The weekly backup does not copy them.
- A post with under 80 characters in all is not a story. It stays in the folder.

A second run adds only the new posts. The collector never asks Facebook for
anything. The posts and their media are for the analysts: keep them out of this
repository.

## Printed issues

`scripts/import-editions.ts` stores the stories of a printed newspaper, from a
folder with one JSON file per issue. The file is named after the day,
`2026-09-29.json`, and lists the stories, each with `url`, `outlet`,
`published`, `title` and `text`:

```sh
cd app
bun scripts/import-editions.ts --db ~/.local/share/observatorio/news.db \
  --pages ~/.local/share/observatorio/pages.db \
  --stories ~/.local/share/observatorio/editions/diario-del-cusco/stories
```

The address is that of the PDF, with the page and the place of the story on it:
`#pagina-13-nota-2`. Issues from before `--from` are skipped, and a second run
adds only the new stories.

## What a story's status means

| Status    | Meaning                                                  |
| --------- | -------------------------------------------------------- |
| `listed`  | Found in a listing, text not read yet                    |
| `stored`  | Full text kept, and searchable in `articles_fts`         |
| `empty`   | Under 80 characters of text, as the cover of an edition  |
| `gone`    | The outlet removed it                                    |
| `outside` | Published before the start date, so its text is not kept |

## From stories to incidents

```sh
bun scripts/incidents.ts --db ~/.local/share/observatorio/news.db
```

`app/scripts/incidents.ts` first sorts the stored stories. One is worth reading
when its title has a crime word, or when title and text together have two
different ones. One word is enough in a Facebook post. The words for a body
found count too ("hallan sin vida", "cadáver"), since that is often how a
killing is first reported. Any other is `unrelated` and never reaches a model.
The rest wait in `readings`, and a model reads them in batches of ten, newest
first. `--batches` ends the run after that many batches. `--since` leaves the
stories published before a day waiting.

Social posts often disguise crime words, as in "s1cario" or "r0b0", or write
them in styled letters. The filter looks for its words in the text as written
and again with each sign read as the letter it stands for.

On Claude, two models share the work. A story goes to Sonnet 5.6 when it has a
gang word ("banda", "cabecilla") or a quoted name, and also holds what looks
like a gang's name: “Los Ejemplos” in capitals, or one from a short list. The
rest go to Haiku 5.5, which costs far less and reads a simple story about as
well. On Codex, Terra reads them all, and on Devin, SWE-2 does.
`app/src/news/models.ts` names the models. `readings.model` says which one read
a story. It is null for the stories read before the split, all by Sonnet 5.6.

A row of `incidents` is one act or police operation in one story: crime,
outcome, date, place, summary, method, weapon, the victim's line of work
(`target`) and the named public place where it happened (`spot`, such as a
market or a prison). `people` counts the dead, injured, detained, leaders,
fugitives, minors and state agents the story reports, without identifying them.
A number the story does not give is left out. `incident_groups` holds the gangs
the story names and their role. A missing fact is null, never a guess. Two
stories about the same act give two rows.

Three columns say how the story stands to the crime. They are null for the
stories read before version 4.

- `happened` is when the crime took place, as exactly as the story says: a day,
  a month or a year. `date` is the day of the outcome, such as the arrest.
- `evidence` is the words of the story that say when. Without them, or when they
  hold no word of time, `happened` is null: a model that finds no date tends to
  give the story's own.
- `news` is `nuevo` for a crime that just happened or was just found, `paso` for
  a new step in an older case, and `recuerdo` when the story only recalls it.

`readings.version` says which version of the prompt read a story. After a change
to the prompt or its fields, raise `READING_VERSION` and run once with
`--reread`: the stories an older version read go back to the queue, and their
old incidents stay until the new ones replace them. `readings.first_read` keeps
the first time, so a story read again is not new to an analyst. `--reread` also
queues the `unrelated` stories that the current filter keeps.

### The answer key

`app/test/reader-key.json` holds the right answers for 324 stories of 2025 and
2026, without their text. Two models labelled them independently, and the
answers where they differed were settled one by one or count neither way. Score
the prompt after every change to it:

```sh
bun scripts/score-reader.ts --db ~/.local/share/observatorio/news.db \
  --districts ~/.local/share/observatorio/series/districts.geojson \
  --account ~/.claude-b --misses
```

It needs the articles, so it runs on the server, and it uses the subscription.
It writes nothing to the news file. Ship a new version only when it beats the
last one.

## From incidents to acts

An act is one crime, however many stories tell it and however long the case goes
on. The site calls it a case. Its number is permanent: `act_ids` holds every
number ever given, and when two acts become one, the older number stays and the
other leads to it. The pages read acts, never incidents.

A new incident gets its place in the file once, within ten minutes:

1. `cases.ts` opens an act for it and adds its row to `act_members`. One from a
   story read again goes back to the act the story was in.
2. `same-words.ts` joins it to an act when its summary has nearly the words of
   another story of the same department, at most four days apart. Most outlets
   print the same agency news, so no model is asked about these.
3. `candidates.ts` finds the few acts that may be its crime, by their words,
   place, groups and deaths, and those of the same days and province even if few
   words match. `same-crime.ts` asks a model which one is. The model can only
   choose among those, and any other answer is asked for again. Each incident is
   settled once. Only stories read by the current version of the prompt are
   asked about. Ten questions share a call, but never two where one offers the
   other's own case: the model then answers with that case. The model misses
   some matches, so three days after its first story each act gets a second
   look, asked once by its main story. That one joins only when the model is
   sure. `asked` in `act_members` is 1 after the first look and 2 after the
   second.
4. `split-crime.ts` looks at the acts that one story tells apart. The story may
   be a round-up of two crimes, or the reader may have made two of one: a
   kidnapping and the killings in it, an attack and the arrest for it. When both
   acts have other stories too, and agree in place and days, a model compares
   those stories and joins the acts only when sure. `act_pairs` keeps the pairs
   asked about. One is asked about again when its stories have doubled. When one
   act has no other story, the model reads the story itself. These pairs are of
   one place, as far as each names it, and at most 30 days apart, because an
   arrest can come weeks after the attack. On 94 such pairs of one day, two
   models agreed that 38 were one crime. Of 40 pairs in two places of one
   department only 2 were, so those are not asked about.
5. The same file then looks at acts that no story ties, of one district and at
   most two days apart. Two outlets can tell one attack so unlike that step 3
   misses it: one has the driver hurt, the other dead. It covers killings, armed
   attacks, extortion, robbery and kidnapping, and joins only when sure.
6. Two attacks of one district, at most four days apart, have a step of their
   own instead of 4 and 5. An attack is a killing, an armed attack or an
   extortion that came to one. When one of the two is an extortion, their
   targets must agree or be missing. The step asks about every such pair, also
   when a story tells both and one act has no other story. An attack counted
   twice spoils every count, so Sonnet answers this one. On 153 pairs of attacks
   on shops, schools and building sites, checked by eye, it joined 8 of 12
   duplicates and no two separate attacks. Haiku joined 3. There are only a few
   pairs a day. What others do after a killing, such as a protest, is not the
   same crime, and a shop can be attacked twice in a few days.
7. It then looks at killings told without their exact day. A later story on an
   arrest or a sentence may recall one as "last year", and would count as a
   second death. Each is compared with the killings of its place and time whose
   victim fits: the same age within a year, or the same trade when an age is
   missing. `scenes.ts` reads the victims, so a killing waits for that first.
8. It last looks at massacres, from four dead. The press recalls one for months
   and dates it by the kidnapping, the finding or an arrest. Each is compared
   with those of its province, in a year or the next, whose dead differ by two
   at most.

Steps 4 to 8 ask about eight pairs in one call, and the model can give one pair
the answer of another. So each sure match is asked about again, alone, before it
joins. A sure "different" there keeps the acts apart. In steps 6 to 8, and for
an act with no other story, a doubt does too. The Codex account that checks the
dates answers steps 7 and 8 when there is one.

`act_members` keeps how each story came to its act (`how`), the reason the model
gave (`why`) and whether it was sure (`sure`). The case shows them beside the
story. Some acts never join:

- Two that one story tells apart, except by steps 4, 6 and 8.
- Two that an analyst separated.
- By the model, two whose crimes the press puts more than a year apart, because
  one arrest can belong to two crimes of the same people.
- By a model in doubt, two that already hold several stories each.

`acts.ts` describes again only the acts whose stories changed. When the service
starts it describes them all, so a change to the rules reaches every act and no
story changes its act. `act_steps` holds the moments of an act: the attack is
one, and so are the arrests, or the hearings, of three days.

What the act says of itself comes from `crime.ts`:

- The date, place and summary come from the attack when a story tells it, never
  from a later arrest elsewhere. `outcome` is the furthest the case got: a
  sentence, then an arrest.
- `crime` is the one most stories give. `ataque_armado`, shots or explosives
  with no death and no known motive, counts only when no story says more, and
  `otro` comes last. On a tie, the arms or drugs a raid turned up come after the
  crime it was for.
- A story that only recalls a crime and does not say when tells no act.
- Nor does an attack that a story of three or more crimes names in passing: no
  day, district, spot, method, weapon or group. It can still join a case.
- `dated` says how much of the date the press gives: 1 the day, 2 the month, 3
  the year. More than half of the incidents have no date, because the story
  never says the day. An act with nothing better takes the publication date and
  has `dated = 0`. So does one whose date falls after its story came out. When
  most summaries of an undated act name only years before their own stories, the
  act takes the earliest (`named-year.ts`), so a crime of 1984 told today does
  not count as today's. `dated = 4` is a crime the press tells only by what came
  later, such as the arrest, with no word of when it happened. It takes the day
  of that first step, counts as no crime of any period, and is always listed as
  an older case that moved. Drugs, arms, contraband, mining and logging come to
  light with the raid, so they keep its day.
- `moved` is the day of the last arrest, seizure or sentence, when it came more
  than seven days after the crime. The main screen lists these older cases apart
  from the crimes of the period.
- `told` is the day of its first story.

The state of a case is `captura` or `condena` when `outcome` is, and `abierto`
otherwise. `abierto` means the press told of no arrest, not that there was none.

`arms` is `explosivos`, `fuego` or `blanca`, from words in the weapon and then
in the method. It is null when the press names no arm.

`act_groups` holds the role of each group in an act and its `backing`, who gives
it that role: `oficial` when a state body does in its own news, `varios` for two
or more outlets, `uno` for one. Outlets that name the group in a weaker role do
not count, and outlets that print the same text count as one.

`act_voices` counts, for each act, its `outlets` and its `voices`: the outlets
that tell it in words of their own. `stories` counts every copy, so use `voices`
to judge how well an act is known. Two texts are copies when half of the shorter
stands word for word in the other, in runs of eight words. The service counts an
act again when its `stories` changes.

`group=ID` keeps every act that names the group, as its victim or its rival too.
Adding `accused=1` keeps only those the press blames it for.

`relations.ts` compares the roles of two groups in one act. `junto` means the
press blames both, which does not prove they work together. `rival` means it
calls one a rival, or one attacked the other. `mencion` is any other case. Each
is counted from the acts when the page asks.

An analyst corrects what is one case, and the change shows at once. A story
taken out opens an act of its own, and `act_apart` keeps the two apart from the
words and the model until an analyst joins them again. A story read again keeps
the correction.

### The answer key for cases

`app/test/case-key.json` holds 218 pairs of stories and whether both tell of one
crime. Two models labelled them independently, and only the pairs on which both
were sure and agreed are in it. Score the matching after every change to it:

```sh
bun scripts/score-cases.ts --db ~/.local/share/observatorio/news.db \
  --districts ~/.local/share/observatorio/series/districts.geojson \
  --account ~/.claude-b --readings /tmp/readings.json --misses
```

It builds the acts of those stories alone, in memory. `wrong` counts the pairs
it joined and should not have, and `missed` those it left apart. A wrong join is
worse: it hides a crime inside another. `--readings` keeps what the reader
answered, so a second run spends only on the matching.

### Groups and similar cases

`similar.ts` suggests other cases with the same crime and province, at most 60
days away. They share a group, a named place, or two of these: the kind of
victim, explosives and the district. It is computed when the page asks and
stored nowhere. It says nothing of who did it.

Places, groups and counts:

- `places.ts` turns the place names into a ubigeo, at the finest level that is
  certain. It reads the map's `districts.geojson` ([series.md](series.md)).
- `group-names.ts` makes one group of the spellings that differ in case,
  accents, quotes, articles, plurals or letters that sound alike: "Los Chuckys"
  and "Los Chukis". "II" and "Nueva" keep groups apart. A name one typing slip
  or one word away, in the same department, is only suggested. An analyst joins
  or hides a group by hand, and new stories follow that. Short forms count as
  spellings too: "NG", "D.E.S.A." and "SJL".
- A group whose name holds another's whole name, as "Los Pulpos de Moche" holds
  "Los Pulpos", is kept apart and listed under it. The one listed above must
  have more acts, and more acts than groups that carry its name: "Los Malditos"
  is a nickname of hundreds of unrelated bands and heads none. `family=1` adds
  the acts of the groups listed under the chosen one. A shared name does not
  prove one organisation, and the site says so.
- `group-trends.ts` lists the groups first named in the last 30, 90 or 180 days
  and the known ones the press accuses most. Each needs two acts. It counts only
  the acts told by outlets read about equally in this period and the one before,
  so a new outlet makes no group grow. The site says that a group rises only for
  a change twice what chance gives, with ten acts or more. It never says that
  one falls: the news of the last days is still being read.
- The reader sometimes takes a victim, a police officer or a company for a
  group. A name with no article makes a group only when some story puts it in
  quotes or after a word such as "banda".
- Each source of an act shows the sentence that first names its group. It is cut
  from the stored text when the page asks, and no model writes it.
- When stories count the people of an act differently, the number most of them
  give stays, and the higher one on a tie.

### Organised crime

`organised.ts` says which acts the lists show by default: extortion, contract
killing, kidnapping, armed attacks, terrorism, trafficking, illegal mining and
logging, smuggling and laundering; a robbery or a homicide with firearms or
explosives; and any act with a named group. The rest stays searchable.

## Victims, hours and kinds of place

`app/src/news/scenes.ts` reads each homicide, contract killing, extortion, armed
attack and kidnapping a second time, once its act is built. From the act's two
longest stories a model says the hour, the kind of place, what the victims were
doing, and each victim's harm, sex, age and trade. It writes no names. The
killings go first, then the newest acts. A total over many crimes, as "60
drivers killed this year", gives no victims.

A time stays only when its words are in the story, and an age only when the
number is. What the story does not say is empty, and the site says how many acts
that is. An act read from one story is read again when more arrive.

SWE-2 and Terra read the same 90 acts and gave the same answer in these shares:

| What            | Same answer |
| --------------- | ----------- |
| Part of the day | 85%         |
| Ages            | 86%         |
| Trades          | 83%         |
| Deaths          | 89%         |
| Kind of place   | 70%         |
| What they did   | 57%         |

No person has checked an answer key, so this says how far two models agree and
not how often they are right. The site does not show what the victims did.

## Demands, attackers and motives

`app/src/news/attacks.ts` asks a second question of the same acts: the money
demanded and how often, how the threat came, how many attackers and in what
vehicle, each suspect's sex, age and nationality, what the attacker was to the
victim, whether the press calls it a feminicide, and the motive. It writes no
names. `act-reader.ts` runs this read and the one above.

The model copies the words that say the amount, the vehicle, the relation and
the motive. A value stays only when those words are in the stories. An age, a
nationality and the word feminicide must be there too. The threats and the
number of attackers have no such check.

A suspect is a person the police hold, seek or accuse. Unknown attackers only
count in the number of attackers: the press calls them "dos sujetos" or
"sicarios", and a sex read from those words would make them all men. Whoever
drove, kept watch or waited to flee counts as an attacker: a gunman who leaves
on a motorcycle someone else drives makes two.

The reader's own model answers. With `--attack-devin-account`, SWE-2 on that
free Devin account answers first, and the reader's model takes over while it
rests. `attacks.model` says which model read an act.

Three models read the same 120 acts, half of them extortions. This is how many
answers were the same as Sonnet's:

| What                | Haiku | SWE-2 |
| ------------------- | ----- | ----- |
| Amount              | 117   | 119   |
| How often           | 118   | 119   |
| Threats             | 102   | 98    |
| Number of attackers | 101   | 109   |
| Vehicle             | 118   | 115   |
| Suspects            | 106   |       |
| Relation            | 114   | 114   |
| Feminicide          | 120   | 120   |
| Motive              | 101   | 105   |

Sonnet is a reference here, not the truth. The prompt was corrected between the
two tests, so a few points between Haiku and SWE-2 mean little. SWE-2 lists more
threats than Sonnet, and most of those are in the story. The suspects were not
compared for SWE-2.

### Why string matching does not replace the model

Rules were written from 100 extortion stories a model had read, then tried on
100 others. Sonnet's answers are the reference:

| Found, and wrongly added   | First rules  | Rules after learning | Haiku        |
| -------------------------- | ------------ | -------------------- | ------------ |
| Amounts, of 43             | 34, 19 wrong | 34, 11 wrong         | 39, 1 wrong  |
| Threats, of 109            | 87, 66 wrong | 82, 29 wrong         | 101, 6 wrong |
| Number of attackers, of 34 | 14, 4 wrong  | 17, 7 wrong          | 28, 9 wrong  |
| Vehicles, of 27            | 24, 11 wrong | 18, 8 wrong          | 27, 1 wrong  |

Learning cut the wrong answers but found few more right ones: a rule sees a sum
of money and not whether it was demanded, stolen or offered as a reward. So
matching has two other uses here. It chooses what to read, and it checks that
the model's quotes are in the story.

## Transport companies attacked

`app/src/news/companies.ts` asks which transport company a violent act was done
to. Only acts against transport are asked, because the name of a shop or a home
can point at its owner. The prompt leaves out a company that carries a person's
name and surname, but the model can miss one.

A name stays only when the stories hold it. Spellings that differ in "S.A.",
"Transportes", a "z" for an "s" or a doubled letter count as one company, so
"EITSA" and "Eitza" are the same. A name and its initials are not joined. Two
companies with one name count as one: six names, such as "El Dorado", appear in
more than one department.

Of the 2,840 acts against transport read on 2026-12-25, 1,242 name a company. In
64 answers read by hand, 44 of 48 names were clearly right, and 14 of 16 blanks
had no name to give.

`app/src/news/attacked-companies.ts` lists the companies hit in the last 30 or
90 days, with their acts since January 2025 and the groups the press accuses. It
takes only acts with a known day. Companies already hit five days or more before
their last act go first, because they are
[hit again most](#groups-and-repeated-victims). Many attacks name no company, so
the page says how many do.

## Streets, corners and neighbourhoods

`app/src/news/spots.ts` asks where each violent attack happened: street, corner,
block, kilometre, neighbourhood, landmark and district. The `spot` of a case
only names a public place, so most streets were missing from it.

A name stays only when the stories hold it. A house number, or the block and lot
of a settlement, is cut before it is stored. The site does not show these
places, because a street can point at a victim's home.

In 72 attacks read on 2026-12-26 with this question, 32 gave a street, 18 a
block, corner or kilometre, and 50 some place. The words quoted were in the
story in all but one.

By that day it had read all 6,809 attacks: 2,677 gave a street and 4,695 some
place. Matching them with OpenStreetMap put 1,726 on the map, 940 of them at a
corner, landmark or short street and the rest at a neighbourhood.

Those points do not clearly show attacks returning to the same spot. With only
exact days, and without attacks stored twice, pairs within 100 m and 5 to 30
days apart were:

| Attacks   | With an exact point | Pairs seen | Pairs by chance |
| --------- | ------------------- | ---------- | --------------- |
| All       | 773                 | 15         | 10.5            |
| Extortion | 293                 | 6          | 3.5             |
| Killings  | 366                 | 2          | 2.6             |

Chance alone gives as many in 7% of tries for all attacks and 8% for extortion,
so a small effect is possible but not shown. Three of the six extortion pairs
are the same victim attacked again. A study of places must use only cases with
`dated` 1: those dated by month raised extortion to 15 pairs. Map data ©
OpenStreetMap contributors.

## Where the next ones are likeliest

Each rule named 20 of the country's districts for each past month, knowing only
what was known before it. The table says what share of that month's cases fell
in them. "Best possible" names the 20 that turned out to have most.

| Rule                   | Police extortion | Violent acts in the news | Killings in the news |
| ---------------------- | ---------------- | ------------------------ | -------------------- |
| Months, cases          | 47, 91,502       | 14, 3,125                | 14, 1,483            |
| Most people            | 40.3%            | 42.5%                    | 40.1%                |
| Most acts in 3 months  | 47.4%            | 44.7%                    | 39.9%                |
| Most acts in 6 months  | 47.5%            | 47.5%                    | 41.1%                |
| Most acts in 12 months | 47.7%            | 47.0%                    | 42.2%                |
| Linear model           | 47.3%            | 47.3%                    | 41.7%                |
| Boosted trees          | 47.5%            | 47.2%                    | 41.9%                |
| Best possible          | 49.5%            | 54.8%                    | 57.6%                |

The models saw the counts of several past periods, the neighbours' counts, the
population and the police reports. They do no better than a plain count, so the
site uses the count, which an analyst can check by hand.

How far back to count was tried again on the news alone, over 11 months. The
table says what share of the next 30 days' cases fell in the 10 districts named:

| Crime            | Cases | 90 days | 180 days | 365 days |
| ---------------- | ----- | ------- | -------- | -------- |
| Extortion        | 1,404 | 36.3%   | 36.8%    | 34.2%    |
| Homicide         | 916   | 26.0%   | 26.1%    | 27.4%    |
| Contract killing | 379   | 25.1%   | 30.6%    | 32.5%    |
| Armed attack     | 325   | 25.8%   | 27.7%    | 25.5%    |
| Robbery          | 1,925 | 23.5%   | 25.5%    | 24.8%    |

The site counts 180 days: the best for three of the five, and never worse than
90 days.

### Smaller than a district

The same was tried on cells of 500 m in Lima, Callao and Trujillo, over 17
months. Matching the corner, spot or short street a case names with
OpenStreetMap gave a point to 27% of the violent cases with a district. The
table says what share of the next month's cases fell in the 3% of cells flagged
by each rule. By chance it would be 3%.

| Cases tested                             | Cases | Most acts in the district | Most acts in the cell, 1 year |
| ---------------------------------------- | ----- | ------------------------- | ----------------------------- |
| All with a point                         | 1,537 | 11.0%                     | 29.9%                         |
| Without whole neighbourhoods             | 1,164 | 12.3%                     | 25.5%                         |
| Also with an exact date, one record each | 803   | 13.3%                     | 22.0%                         |
| Of those, at a point not seen before     | 570   | 11.6%                     | 9.5%                          |

The cells win only by naming again a spot already in the news, such as a market
or a station. Where no case had that point before, they do no better than the
district. A logistic model and boosted trees did not clearly beat a count of all
past cases. So the map stays by district.

### Two ways of extorting

On 2026-12-25 the extortion cases since 2025 with explosives were compared with
those with shots. 86 cases with both are left out.

| Share of the cases that say it | Explosives (1,117) | Shots (1,256) |
| ------------------------------ | ------------------ | ------------- |
| Before dawn                    | 57 %               | 30 %          |
| At a home or a shop            | 69 %               | 33 %          |
| The victim was working         | 32 %               | 75 %          |
| One payment asked              | 89 %               | 64 %          |
| Someone hurt or killed         | 5 %                | 40 %          |

Each year shows the same. So do shops alone, except for the kind of place and
the payment, which are alike there. Gangs do not specialise more than chance
gives (26 gangs, p 0.27). A killing for extortion counts as a killing, so the
last row leaves those out.

In Lima, cases with explosives fell from 201 in the first half of 2025 to 80 in
the first half of 2026, while cases with shots went from 197 to 233. About half
of the change in shares comes from more attacks on transport. The rest remains
with the mix of targets held fixed. La Libertad shows no fall.

Attacks on transport for extortion keep to working days: 19 % fall on a weekend
in 2025 and in 2026 (95 % interval 16 to 23 %), where an even spread gives 29 %.

These links were tested and not found:

- Extortion reports do not announce killings, by month or by year.
- Attacks do not clearly fall in the 28 days after an arrest or a gang capture:
  0.92 times in 2025 and 0.90 in 2026, within chance.
- Paydays make no difference.
- Provinces where the police seize more explosives have more attacks with them,
  but the link fades when each is taken as a share of arms cases (p 0.10).

### Groups and repeated victims

On 2026-12-25 the cases since 2025 with an exact day and a district were tested
against the same cases with their dates or groups shuffled.

**Groups keep to an area more than they move.** Of the 12 groups with 14 or more
cases in Lima and Callao, six stay closer together than chance gives (p 0.003 or
less): Los Injertos del Rímac (4.5 km between its cases on average, where any
accused cases are 16.6 km apart), La Federación, Los Occidentales, Los Injertos
del Norte, La Nueva Generación and Los Injertos del Cono Norte. Tren de Aragua,
Los Mexicanos and Los Chukis are spread over the city. No group's centre clearly
moved between its first and second half, and groups do not reach new districts
by going to the nearest one (9.3 km, the same as chance). Any band can sign with
a known name, so a wide spread may be several bands.

**An attack is repeated on the victim, not on the streets around it.** Pairs of
cases of 2 to 7 days apart, for the 1,209 with a map point:

| Distance      | Found | By chance |
| ------------- | ----- | --------- |
| Same point    | 46    | 25        |
| 50 to 500 m   | 26    | 27        |
| 500 m to 1 km | 75    | 71        |
| 1 to 2 km     | 205   | 231       |

Most extortion pairs at one point are the same home, shop or company.

**Transport companies are hit again soon.** The stories name 343 companies
([Transport companies attacked](#transport-companies-attacked)) in 572 attacks
and threats that the press told within three days:

| Attacked again within | Found | By chance |
| --------------------- | ----- | --------- |
| 7 days                | 9 %   | 2 %       |
| 14 days               | 14 %  | 4 %       |
| 30 days               | 17 %  | 9 %       |

Some repeats are one attack stored twice, or a threat and an attack of one
demand. With records of one company up to four days apart counted once, 12 % are
hit again within 30 days, against 6 % by chance.

Of the 66 repeats within 30 days with both districts known, 55 % fall in another
district. A list of the companies hit in the last 30 days has 21 names a week.
Of them, 3.6 % are hit the next week, against 1.1 % of all those ever hit. The
list catches 15 % of that week's attacks on named companies.

**The extra danger lasts two weeks, and a past attack or a note tells who is in
it.** This counts attacks only, not threats alone: 417 on 284 companies. Records
up to four days apart are one attack, and the pairs up to 30 days apart were
read by eye to leave out attacks told twice. Next attacks per 100 companies in
30 days:

| Days since the attack | Found | By chance |
| --------------------- | ----- | --------- |
| 5 to 14               | 16.6  | 5.7       |
| 15 to 30              | 6.0   | 5.4       |
| 31 to 60              | 5.7   | 5.0       |

Attacked again within 60 days:

| After an attack                 | 2025      | 2026     |
| ------------------------------- | --------- | -------- |
| The company had been hit before | 15 of 52  | 17 of 67 |
| It had not                      | 12 of 171 | 8 of 92  |
| Hit before, or a note was left  | 19 of 72  | 20 of 78 |
| Neither                         | 8 of 151  | 5 of 81  |

A company hit often may be a large one, or one the press follows, so a past
attack marks the risk and does not explain it. After a killing the next attack
is rarer (5 of 97, against 47 of 285), and the data does not say why. The second
attack is no worse than the first: 14 of 65 companies had a worse one and 15 a
milder one.

**Attacks concentrate where a company's routes end.** Route data from TuRuta
([sources.md](sources.md#bus-routes-of-lima-and-callao)) covers 87 attacked
companies of Lima and Callao. Of the 52 attacks with a map point near their
company's route, 20 are within 1 km of one of its ends. The length of the routes
gives 6, and other extortion near the same routes gives 9. It holds in 2025 (9
of 23), in 2026 (11 of 29) and with one attack per company (8 of 30). The press
may name a last stop more often than a street in the middle of a route, which
would raise the count. Some routes date from 2016 and 2017.

**Attacks do not pass along a shared route.** Companies attacked within 7 days
of each other share 13 % of their streets, and chance gives 11 to 14 %. Sharing
a last stop shows no link either. Among the companies with a known route, a list
of 20 by their own past attacks holds 38 % of the later ones. A list by shared
streets holds 14 %.

These were tested the same day and do not hold either:

- **A lesser attack rarely comes before a killing.** Of 116 killings at a named
  company, 11 had an attack on it in the 60 days before, against 13 by chance.
- **How an attack was done does not tell the group.** With each group's past
  cases as a guide, the accused group was among the first three guesses in 67 %
  of 46 attacks in Lima, against 51 % by chance, which is within chance.
- **Killings hardly bring more killings.** In the death records from 2023, a
  home district has 4 to 8 % more pairs of killing days within a week than
  chance gives.
- **An attack on a gang member brings no clear reprisal.** Attacks within 5 km
  are more common in the two weeks after 50 such attacks, and as common in the
  two weeks before. The same holds for 279 cases the press lays to a rivalry. So
  attacks cluster in tense periods, and the first one does not announce more.
- **Arrests of a named gang show no clear effect.** Extortion attacks within 5
  km of 2,275 arrests are about as many in the two weeks after as in the two
  weeks before: the change of -6 % is within chance (-13 to +2 %).
- **Transport strikes show no effect.** In the week after 9 strikes in Lima and
  Callao there were 0.92 attacks on transport a day, against 0.96 on other days.
  With 9 strikes, only a large change would show.
- **Vehicle thefts do not rise before attacks.** Many attackers ride a
  motorcycle, so thefts could come first. In the two weeks before 862 shootings
  and killings of 2026, their districts had 1.02 times their usual reports of
  stolen vehicles (1.00 to 1.04). Before 475 attacks by motorcycle it was 1.02
  (0.99 to 1.04). The reports do not tell motorcycles from cars, so a rise in
  motorcycles alone could be hidden.

### Shops, schools and building sites

The press seldom names these victims, so two questions replace the one asked of
transport companies: does the area stay at risk, and what does the story tell of
the victim's past?

**The area does not stay at risk.** Pairs of violent attacks in one district,
against 1,000 shuffles of the dates, after the reader joined the attacks stored
twice:

| Target, and days apart  | Pairs | By chance |
| ----------------------- | ----- | --------- |
| Shops, 5 to 14          | 196   | 190       |
| Schools, 5 to 14        | 19    | 12        |
| Building sites, 5 to 14 | 13    | 14        |
| Building sites, 2 to 4  | 12    | 3         |

The excess in schools is one wave: 15 of the 19 pairs are attacks in Comas in
February and March 2025. Building sites two to four days apart stand out in both
years. That rests on 12 pairs, so it is a lead.

**The victim often had a warning.** Haiku read up to two stories of each of 777
extortion attacks since 2025:

| What the story tells of the victim       | Attacks    |
| ---------------------------------------- | ---------- |
| Threatened or attacked before            | 372 (48 %) |
| Attacked before                          | 121 (16 %) |
| Had gone to the police before the attack | 65 (8 %)   |

The shares are almost the same in 2025 and in 2026. For the last two rows, the
answers whose quote did not support them were removed. The first row keeps some
wrong ones: in 30 undated threats checked against their story, 25 clearly came
before the attack. Stories that say nothing count as no, so the true shares may
be higher. Where the story gives the time:

| Time passed                             | Median  | Within 14 days | Within 30 days |
| --------------------------------------- | ------- | -------------- | -------------- |
| From the first threat to the attack, 85 | 19 days | 40 %           | 67 %           |
| From the last attack to this one, 58    | 10 days | 60 %           | 78 %           |

So a threat or a report is the moment to protect the victim. These counts give
no risk: the press does not tell of the threatened victims who were never
attacked. It may also tell a recent threat more often than an old one, which
would shorten the times.

### Hours of the attacks

Each target has its own hours, and they repeat. The four hours with most attacks
were chosen on 2025 and then counted on 2026. An even spread gives 17 %:

| Attacks on                 | Hours    | Share in 2026 | 95 % interval |
| -------------------------- | -------- | ------------- | ------------- |
| Transport                  | 19 to 23 | 42 %          | 34 to 50 %    |
| Transport, killings        | 19 to 23 | 48 %          | 36 to 61 %    |
| Shops                      | 00 to 04 | 33 %          | 25 to 42 %    |
| Shops, extortion           | 00 to 04 | 41 %          | 30 to 52 %    |
| Individuals                | 20 to 00 | 36 %          | 31 to 41 %    |
| Individuals on north coast | 20 to 00 | 44 %          | 35 to 53 %    |

North coast means La Libertad, Lambayeque, Piura and Tumbes. Only 1,491 attacks
have an exact hour. Extortion attacks on transport, taken alone, and killings at
shops have no clear hours: too few are timed.

### Districts and hours to watch

Each week of 2026 up to November, lists were made for Lima and Callao from the
attacks on transport known until then, and set against the attacks of the
following week. A district counts once a day:

| List                                            | Attacks it holds | 95 % interval |
| ----------------------------------------------- | ---------------- | ------------- |
| 10 districts with most past attacks             | 60 % of 294      | 55 to 66 %    |
| 10 most populated districts                     | 46 % of 294      | 40 to 51 %    |
| Those 10 by past attacks, only from 19 to 23    | 30 % of 83       | 20 to 41 %    |
| 20 companies by past attacks, recent ones first | 22 % of 156      | 15 to 29 %    |

About 47 % of the people of Lima and Callao live in the 10 districts. With the
hours, the list covers 3 % of all district-hours. The names hardly change from
month to month, so it tells where to keep watch and not what is about to happen.
`app/src/news/attacked-districts.ts` makes the list and the first screen shows
it.

- **The company list is weak alone.** 83 of the 156 attacks hit a company never
  named before.
- **Smaller areas do not do better.** Thirty squares of 1 km by past attacks
  hold 17 % of 111 attacks with a map point, and 5 % of those at a new place.
- **Route ends do not improve a list.** Attacks concentrate near them, but there
  are too many to watch. Thirty squares near the ends of companies already
  attacked hold 3 %, and adding them to past attacks changes nothing clear.
- **Shops gain little.** For them, 10 districts by past attacks hold 56 % of
  210, against 50 % for the most populated, which is within chance.

### The north coast

The same weekly test was run for La Libertad, Lambayeque, Piura and Tumbes. The
share of the following week's extortion attacks that each list of districts
holds, of 120 attacks in 2026:

| List of the 200 districts | By past attacks | By police reports | By people |
| ------------------------- | --------------- | ----------------- | --------- |
| 10 districts              | 59 %            | 48 %              | 46 %      |
| 20 districts              | 78 %            | 71 %              | 58 %      |

- **Inside one province a list gains nothing.** In Trujillo, 5 of the 12
  districts hold 75 % of 63 extortion attacks by past attacks and 73 % by
  people. The first screen therefore shows no list for the north.
- **The late evening repeats.** The four busiest hours of 2025, 20 to 24, hold
  40 % of the 150 timed attacks of 2026, extortion or not. An even spread gives
  17 %.

Attacks on transport since 2025 are a different problem in each department:

|                         | La Libertad | Piura |
| ----------------------- | ----------- | ----- |
| Attacks                 | 80          | 39    |
| On a company's vehicles | 71 %        | 15 %  |
| That killed someone     | 31 %        | 51 %  |

- **In Piura the target is mostly a mototaxi or taxi driver.** The difference in
  companies holds in 2025 and in 2026. The one in killings is weak (p = 0.046).
- **In La Libertad most are outside Trujillo.** 61 % of the attacks on transport
  happen in other provinces, against 26 % of its other extortion attacks. Many
  are along the Pan-American highway, from Chao to Chepén.
- **A company is hit again elsewhere.** In La Libertad, 7 of 14 repeat attacks
  on a company were in another province, against 11 of 119 in Lima and Callao.

The kind of target is read from words in each summary, so these shares are
approximate, and an attack the press does not tell is missing.

### Suspects under 18

Of the 2,561 violent cases since 2025 that tell a suspect's age, 378 have one
under 18. The share is 35 % in Callao, 28 % in La Libertad, 13 % in Piura and 11
% in Lima. The order stays the same when a case with no age counts as adults
only. The press may give a minor's age more often than an adult's, so read the
shares as a comparison between places.

Minors appear more in cases with explosives: 103 of 405, where the same mix of
department, crime and year gives 73 (62 to 84). It holds in both years. Without
La Libertad it is clear in 2025 and within chance in 2026.

### States of emergency

The dates come from the press. Months or days before and after each change were
compared with the same change in places without it, and with other dates.

- **No change shows when all of Lima and Callao enter or leave one.** Extortion
  reports, robbery reports and homicides stay within chance in March, May, July
  and October 2025. Chance is wide here, so a small effect could be hidden.
- **The one of September 2024, in 14 districts, is a lead and not a proof.**
  Over three months their extortion reports fell 26 % against the rest of Lima.
  Most of that is a rise elsewhere: in most of the 14, reports rose too. Their
  homicides fell 37 % against the rest. Districts chosen at a peak fall by
  themselves: a fall in reports as large appears in 2 to 16 % of other dates,
  and one in homicides in 6 %. Robbery reports did not change.

### What came before a killing

On 2026-12-26 Haiku read up to two stories of each of the 2,273 killings since
2025, and answered whether they tell an earlier threat, attack, police report or
protection order:

| Killings                  | Cases | An earlier warning told |
| ------------------------- | ----- | ----------------------- |
| All                       | 2,273 | 13 %                    |
| Extortion                 | 236   | 47 %                    |
| Women, by a partner or ex | 209   | 31 %                    |
| Gangs                     | 256   | 10 %                    |
| Robbery                   | 138   | 2 %                     |

- **Extortion:** 49 % in 2025 and 44 % in 2026. The victim had been attacked
  before in 8 %, and had gone to the police in 5 %.
- **Women killed by a partner or ex:** 25 % had been attacked before, 14 % had
  gone to the police and 6 % had asked for or held a protection order.
- **The time left is not known.** The day of the last extortion warning is told
  in only 14 cases.

A story that tells no warning counts as none, so the true shares may be higher.
They say how many killings had a warning, not how many warnings end in one.

The stories give no reason for 1,032 of the 2,273 killings. The extortion row
holds only those where it is the reason told. Haiku was asked again about 791
killings whose stories use a word of extortion and that had another reason or
none. In 97, someone ties the killing to it, and in 86 of those it is the police
or prosecutors. Some are disputes between gangs over who collects. In 22 someone
denies it. In the other 672 the word is about something else, such as another
case or the line for reports.

### By department

Police reports in the year to November 2026 and registered homicides of 2025,
per 100,000 people:

| Department    | Extortion | A year before | Homicides |
| ------------- | --------- | ------------- | --------- |
| Tumbes        | 330       | 220           | 28.9      |
| La Libertad   | 160       | 206           | 11.0      |
| Lima          | 88        | 112           | 7.4       |
| Madre de Dios | 77        | 53            | 33.5      |
| Callao        | 65        | 76            | 15.5      |
| Piura         | 57        | 133           | 7.2       |

- **Few districts hold most of it.** In most departments, half of the extortion
  reports fall in one to three districts. In Lima, in 9 of 171.
- **Each department has its own crime in the press.** Extortion leads in La
  Libertad and Lima, illegal mining in Madre de Dios (48 % of its cases) and
  Amazonas (30 %), and drugs weigh most in Ayacucho, Moquegua and Huánuco (about
  24 %).
- **The victims of extortion attacks differ too.** Transport is the target of 60
  % in Callao and 53 % in Lima. Shops lead in Tumbes, Ica, Arequipa, Áncash,
  Piura and Lambayeque.
- **Explosives** appear in 75 % of the extortion attacks of Tumbes, 64 % in La
  Libertad, 27 % in Lima and 14 % in Callao.

Groups stay at home. Of the 74 with 8 or more placed cases, the median one has
90 % in a single department. Of the 45 with 10 or more placed by district, 28
keep to fewer districts than chance gives, and half of a group's cases fall in
about three. Away from home, 15 % of the cases are attacks, against 26 % at
home. The size of a group cannot be estimated: arrests give a floor, and one
operation may name several groups.

### Where these findings hold

The main ones were counted again without the five largest outlets, by region and
by year, on 3,118 dated attacks:

| Finding                                     | Years apart | Without the five | Outside Lima and Callao |
| ------------------------------------------- | ----------- | ---------------- | ----------------------- |
| A company is hit again in 5 to 14 days      | holds       | holds            | not shown: 100 attacks  |
| Attacks on transport peak from 20 to 24     | holds       | holds: 38 %      | holds: 35 %             |
| Attacks on shops peak from 0 to 6           | holds       | holds: 50 %      | holds: 48 %             |
| 20 districts hold much of next month's ones | 56 and 46 % | 56 %             | 45 %, against 88 %      |

**A model adds nothing to counting.** Each week, lists of the companies
likeliest to be attacked were made from all the signs together and from each
one. Of 95 attacks, a list of 20 names holds 30 by a logistic model, 29 by trees
and 31 by the number of past attacks or of past threats. Lists are therefore
ordered by who was attacked or threatened before.

### How the press tells an attack

Of 6,584 dated attacks, the first story comes the same day for 34 %, the next
day for 36 %, within a week for 25 % and later for 4 %. One day is enough for 85
% of those in Callao and 78 % in Lima and La Libertad, but for about half in Ica
and Arequipa. One outlet alone tells 58 % of the cases. One story in ten nearly
repeats the text of another outlet.

### What these counts miss

The press seldom says an attack was ordered from a prison: at most 224 of 11,716
extortions, killings and armed attacks, and many of those only mention one. That
is too few to tie cases to a prison.

The press seldom tells of extortion by street lenders: 2 to 4 % of the stories
with extortion in the title mention such loans.

An attack makes another in the same area a little likelier for three days: 1.12
times for killings and 1.22 for transport, against 400 shuffles of the dates.
That is too weak to name a place.

The count follows the press, so a district the press ignores looks calm. The
same happens with police reports: in a simulation of Bogotá with uneven
reporting, a model found a fifth of one district's true hot spots and too many
in another ([Akpinar et al., 2021](https://arxiv.org/abs/2102.00128)).

## Running it

The host runs it as the service `observatorio-incidents`. It spends
subscriptions, not an API key. The options in the service file choose whose, and
one provider does all the work: Codex when `--codex-account` is given, else
Devin when `--devin-account` is, else Claude.

### The date check

With `--date-check-account`, a signed-in Codex home,
`app/src/news/date-check.ts` has Terra answer again when each crime happened and
whether it is news. Those are the two things SWE-2 is weakest at. On the answer
key the check takes its invented dates from 17 to about 5 of 213 crimes, and its
wrong kinds of news from 34 to about 18. The crimes found and the stories joined
stay the same.

The answers are short, so a thousand stories take less than 1% of the week of a
`prolite` account. When the check fails, the reader's own answers stay and the
log says `dates not checked`.

### On Codex

`--codex-account` names a signed-in Codex home, the one `CODEX_HOME` points to;
repeat it to share the work. An answer does not say how full the account is, so
`app/src/news/codex-quota.ts` asks every five minutes, which spends nothing. The
account then stops at the same ceilings as [Claude's](#on-claude).

A thousand stories take about 1% of the week of a `prolite` account. On the
answer keys Terra finds as many crimes as SWE-2 and invents fewer dates. But it
also reports more crimes that a story only mentions, and it leaves out details
that tell two stories of one crime: 111 of 126 such pairs end up joined, against
125 with SWE-2. So it stands by for when Devin cannot do the work.

A session has no shell and its folder is deleted after the answer.

### On Devin

`--devin-account` names a signed-in Devin data folder, the one `XDG_DATA_HOME`
points to; repeat it and the accounts take turns.

SWE-2 is free on Devin, up to a rate limit that an account meets when it has too
many calls open. So `app/src/news/devin.ts` keeps at most five open per account,
whatever `--parallel` says. A refused account rests until the reset the refusal
names. On the answer key SWE-2 finds as many crimes as Claude. It is worse at
when a crime happened and at telling a new crime from a step in an old one.
`readings.model` says which stories it read, so Claude can read them again.

A session has no tools and its folder is deleted after the answer.

### On Claude

`--account` names a signed-in Claude Code config folder; repeat it to share the
work, and each batch goes to the free account with the emptiest week.
`--parallel` sets how many batches run at once. The comparison of acts runs
beside the reading and spends the same accounts.

Every answer says how full the account's quota is, and `app/src/news/budget.ts`
stops before it is spent:

| Window    | Stops at | Until                                     |
| --------- | -------- | ----------------------------------------- |
| Five hour | 80%      | Its reset                                 |
| Week      | 80%      | Its last day, when it may go on up to 95% |

An account that `--whole-week` names goes first whenever it is free, and has
neither stop: it runs to 100% of both windows. When its week is spent it is
tried again every half hour, so a week reset by hand is found.

An account that lost its login or was refused rests for half an hour. No story
loses a try to a pause. The log shows both windows after every batch:

```sh
journalctl --user -u observatorio-incidents -f
```

The prompt forbids names of people, ID numbers, plates and addresses. A role
such as `presunto_autor` is what the press reported, not a finding of guilt.

The reader still writes some names. `person-names.ts` finds the people a story
introduces by role, age or "identificado como", and puts `[nombre omitido]`
where the summary, method, spot or quoted evidence repeats one. A name that
opens with a common first name (`first-names.ts`) goes even when the story never
introduces it. Aliases go too. Streets, schools, districts and gangs that carry
a person's name stay. It runs on every story read, and on all stored incidents
when the service starts. A name with a rare first name that the story never
introduces can slip through.

The model also sees headlines when it compares cases, so `reasons.ts` holds its
reasons to a stricter rule. A capitalised name stays only when it is a place or
the stories of the case have it. This can take out a brand too.

Only press text goes to the model. Internal documents must never use this path.

## Known gaps

- Gestión and Ojo Público put part of their stories behind a login or payment.
- A story that El Comercio, Correo, Ojo, Trome, La República or Panamericana
  does not list, and that the Wayback Machine never saved, is missed.
- La República's older stories come only from its section Sociedad.
- A story that sums up several captures in passing can yield no incident.
- The text names people as the press published it. The corpus file stays on the
  host that collects it.
