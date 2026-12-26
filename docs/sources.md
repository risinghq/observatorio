# Sources

This document records how the project finds and judges a data source, which
sources it uses, and which it measured and turned down. Read it before adding a
source. [series.md](series.md) holds the file contract for the sources the map
already uses, and [news.md](news.md) holds the news flow.

## Where to look

Three kinds of place have given sources:

1. **The open data catalog** (<https://www.datosabiertos.gob.pe>). It is a CKAN
   site: each dataset has a page and a JSON API.
2. **ArcGIS REST services.** Many institutions publish their maps with ArcGIS.
   Behind the map sits a layer that answers plain HTTP queries.
3. **News sites.** Papers report events with a date and a place that no official
   statistic carries.

## How to probe

A probe asks for a little, reads the answer and decides. Nothing large is
downloaded yet. Keep each probe as a command that can be rerun.

### CKAN catalog

```sh
curl -A "observatorio/0.1" \
  "https://www.datosabiertos.gob.pe/api/3/action/package_show?id=denuncias-policiales-registradas-nivel-nacional-mininter"
```

The answer lists the dataset's resources and a `license_title`. The file name
changes with each release, so a client finds the resource by its name prefix and
does not store the URL. This API returns `result` as a one-element list, not an
object.

The host answers curl's default User-Agent with HTTP 418 (a web application
firewall) and a custom one with 200. Every project client sends its own
User-Agent.

### ArcGIS layer

A layer is queried at `.../FeatureServer/<n>/query`. These parameters matter:

| Parameter                           | What it does                                       |
| ----------------------------------- | -------------------------------------------------- |
| `where`                             | Filters rows. `1=1` asks for all.                  |
| `returnCountOnly=true`              | Returns only the row count. It is the first probe. |
| `outFields`                         | Picks the columns. It is the privacy allow-list.   |
| `returnGeometry=false`              | Leaves out coordinates.                            |
| `resultOffset`, `resultRecordCount` | Page through the rows.                             |
| `orderByFields`                     | Fixes the order, so pages do not repeat rows.      |
| `f=json`                            | Asks for JSON.                                     |

Each service sets a `maxRecordCount`, the largest page it returns.

### robots.txt

Read `robots.txt` before anything else. A site answers in one of three ways:

- **200 with rules.** Obey them. `datosabiertos.gob.pe` also asks for
  `Crawl-delay: 10`.
- **404.** There are no rules.
- **Something else, because the host has no such path.** The Ministerio del
  Interior's ArcGIS host answers 403 with `Invalid URL`. That is not a ban.

A 429 on `robots.txt` means the site asks the client to stop. Stop and report
the URL.

## Criteria

Judge every source with the same questions:

| Criterion     | Question                                                                    |
| ------------- | --------------------------------------------------------------------------- |
| Place, time   | Does it carry district and month, or something finer?                       |
| Licence       | Does it say what may be done with the data? Does it require attribution?    |
| `robots.txt`  | Does it allow the path? Does it ask for a delay?                            |
| Personal data | Are there names, ID numbers, addresses, birth dates or free text?           |
| Quality       | Are the coordinates and codes reliable? Does the data change after release? |

Personal data does not rule a source out. It means the source is read through an
allow-list of columns and only aggregates are published.

## Sources in use

| Source                                                   | What it gives                                 | Licence                                | Where                           |
| -------------------------------------------------------- | --------------------------------------------- | -------------------------------------- | ------------------------------- |
| SIDPOL report CSVs (Ministerio del Interior)             | Police reports by district and month          | ODC-BY                                 | `mise run series`               |
| SIDPOL ArcGIS layer                                      | Reports by district, month and shift          | Same records as the ODC-BY CSVs        | `mise run series` (`turnos*`)   |
| INEI population projections                              | Population by district and year, for the rate | Reference data; cite INEI              | `mise run series`               |
| IGN district boundaries (IDEP geoportal)                 | Polygons of the 1,891 districts               | No explicit reuse licence in the terms | `mise run series`               |
| Security plan indicators, CEIC (Ministerio del Interior) | Homicides by province and year, to 2024       | ODC-BY                                 | `mise run series` (`homicides`) |
| SINADEF death records (Ministerio de Salud)              | Homicides by home department and year         | ODC-BY                                 | `mise run series` (`homicides`) |
| Outlets and state bodies                                 | Full text of the stories since 2025           | Each site sets its own                 | [news.md](news.md)              |

## Not ported

The retired extortion map used these. The Mapa leaves them out because none of
them gives a figure for every district.

| Source                       | What it gives                                 | Why the Mapa leaves it out                                                       |
| ---------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| Gobierno Regional del Callao | Victim sex, age and occupation, one province  | One province out of 196. A national map would show it as the only data.          |
| Piura judicial district      | Sentences by year, court province and offence | The place is the court's seat, not the event. It records sentences, not reports. |
| INPE inmate layer            | Inmate profile by home district               | It exposes names and ID numbers, has no licence and has no time field.           |
| INEI ENAPRES microdata       | Urban crime victims by department and year    | It has no district figure. See "The INEI survey counts the unreported".          |

## Findings that shaped the design

### The SIDPOL layer's coordinates are repaired

`SIDPOL_DELITOS_TOTAL/FeatureServer` has one layer with one point per report
(about 2.2 million) and more fields than the CSV. Its id changes when MININTER
republishes it (1 until 2026-10, 25 on 2026-11-25), so the pipeline reads it
from the service. On 2026-11-25 it covered 2026-01 to 2026-10, a shorter span
than the CSVs. A statistics query on 2026-10-24 counted the 39,915 extortion
rows by `ESTADO_COORD`:

| `ESTADO_COORD`       | Rows          | What happened                                                        |
| -------------------- | ------------- | -------------------------------------------------------------------- |
| `CERO_AMBAS`         | 24,023 (60 %) | The source had `0,0`. The ministry put the police sector's centroid. |
| `INVERTIDA`          | 13,264 (33 %) | Latitude and longitude were swapped. The ministry fixed them.        |
| `UBIGEO_NO_COINCIDE` | 2,628 (7 %)   | The point is in Peru but in another district.                        |

No extortion row has a clean coordinate. A point map would show police sector
centres as if they were events. Aggregate by district, shift and sector, and do
not request geometry. `direccion_hecho` is free text that can name a business;
leave it out too.

On 2026-12-25 the layer held 537,120 reports of January to October 2026, and
`ESTADO_COORD` and `direccion_hecho` were gone. It adds reports in monthly
uploads, dated in `fecha_actualizacion`. The upload of 2026-12-02 is the one of
2026-11-02 again, so 49,333 reports are there twice and October looks double.
The pipeline leaves out an upload whose count for every month equals an earlier
one's.

`modalidad_hecho` separates crimes the CSVs join, such as vehicle theft
(`HURTO DE VEHICULO`, `ASALTO Y ROBO DE VEHICULOS`) and killings by firearm
(`HOMICIDIO POR PAF`). It does not tell motorcycles from cars.

### The INPE layer exposes names

`MAPEO_2022/FeatureServer/0` has 101,881 rows, one per inmate. It is public and
keyless, and it exposes full name, ID number, home address and a point for each
inmate. It has no time field. Read seven profile fields (offence, legal status,
gender, age and the three levels of home district) and publish counts. That an
institution exposes the data does not permit copying it.

### The Piura file has an ID number in every row

The Piura judicial district CSV (2,450 prison sentences, 2020-01 to 2026-05)
carries ID number, birth date, sex and case number in every row. It has no date
or place of the event, only the court's seat, so it records sentences, not
incidents. Read three columns (offence, court province, sentence date); the
others never enter memory.

### The news and the official homicide counts complete each other

The SIDPOL CSVs have no homicide series, and the layer has one for 2026 only. So
two other sources were measured on 2026-12-24 against the deaths in the news
cases. Both are in the open data catalog under ODC-BY.

| Source                                             | What it gives                                                                  | Limits                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| SINADEF death records (Ministerio de Salud)        | One row per death: day, age, sex, home district, causes, kind of violent death | The place is the home, not the event. Past months keep growing. The file is 550 MB and ended on 2026-11-30. |
| Security plan indicators (Ministerio del Interior) | Homicides by district and year from the interinstitutional committee, CEIC     | Indicator `30`. Years 2014 to 2024 only. It lists a district only when it has homicides.                    |

The committee counted 3,422 homicides in 2024; SINADEF marks 2,082 deaths of
that year as homicide. The gap differs by place: SINADEF has 82 % of the
committee's count in La Libertad, 62 % in Lima and 34 % in Junín. SINADEF alone
therefore cannot rank places.

From January 2025 to September 2026 SINADEF marks 3,842 deaths as homicide. It
has another 486 deaths by firearm whose kind is `NO SE CONOCE` (359) or
`SIN REGISTRO` (127). Some of those can be suicides or accidents.

The news cases with an exact day hold 2,374 deaths in 2025, against 2,255
homicides in SINADEF. The totals are close, but they are not the same deaths. A
test linked 895 attack cases with one dead person and one age in the summary to
a death in the same department, from one day before to three days after, with an
age at most one year apart. The same test with the dates moved 8 to 12 weeks
measured the links that happen by chance:

| SINADEF kind of death | Cases linked, without chance |
| --------------------- | ---------------------------- |
| `HOMICIDIO`           | 57 %                         |
| `NO SE CONOCE`        | 12 %                         |
| `SIN REGISTRO`        | 2 %                          |
| Any of the three      | 69 %                         |

About one in five linked killings is not marked as homicide. The other 31 % are
not proof of a missing record: the age can be the attacker's, the victim can
live in another department, and the news can be wrong.

The news does not cover every place alike. With each massacre counted once, its
murders of 2025 are 59 % of the committee's 2024 count in Lima, 78 % in La
Libertad, 88 % in Callao, 102 % in Piura, and 24 to 28 % in Cajamarca, Cusco,
Lambayeque and San Martín. **Cobertura de la prensa** shows every place. A map
of news cases must not be read as a map of homicides. A low district count can
also be a story placed only at province level, as with Pucallpa, so compare
provinces.

News cases of extortion follow the police reports by department (rank
correlation 0.89, 2025-01 to 2026-10), at about 9 cases per 100 reports.

Read SINADEF through an allow-list: day, age, sex, home department, kind of
violent death and causes. Do not store its rows or a link between a case and a
death. A link would attach a health record to a person the press names. Publish
counts only.

### The INEI survey counts the unreported

ENAPRES asks people of 15 and older in urban homes about the crimes they lived
in the 12 months before the interview. The open data catalog has the 2024 and
2025 microdata under ODbL. It was measured on 2026-12-25. The margins are 95 %,
with the sampled block as the cluster and no strata.

| Measure                          | 2024          | 2025          |
| -------------------------------- | ------------- | ------------- |
| People asked                     | 62,349        | 60,214        |
| Suffered extortion or an attempt | 0.87 % ± 0.12 | 1.23 % ± 0.16 |
| Suffered extortion               | 0.24 % ± 0.06 | 0.48 % ± 0.12 |
| Extorted people who reported it  | 31 % ± 14     | 24 % ± 12     |

- In 2025, 2.47 % ± 0.66 of the people in a household with a business suffered
  extortion or an attempt, against 0.74 % ± 0.18 of the rest. The question asks
  about the household, not about the person.
- La Libertad is the highest in both years: 2.21 % and 3.58 % ± 0.79. The
  margins of most other departments are too wide to rank them.
- By department in 2025, the rank correlation of the rates is 0.80 between
  police reports and news cases, and about 0.5 between the survey and either.
  The wide margins of the survey lower that figure.
- The questionnaire changed in 2024 and again in 2025, when the crime chapter
  moved and lost offences. Fraud fell from 3.8 % to 2.0 % that year. Do not read
  the whole rise in extortion as real.
- The calculation gives 3.76 % for fraud and 15.4 % for robbery in 2024, against
  the 3.8 % and 15.7 % published. For any offence it gives 28 to 30 %, depending
  on the offences counted, against 27.1 %. The official list was not found.

The editions of 2019 to 2023 share one questionnaire. Beside them are the
extortion reports of SIDPOL:

| Year | Extortion or an attempt | Extortion     | Police reports |
| ---- | ----------------------- | ------------- | -------------- |
| 2019 | 1.92 % ± 0.22           | 0.22 % ± 0.07 | 3,710          |
| 2020 | 1.21 % ± 0.19           | 0.12 % ± 0.05 | 2,688          |
| 2021 | 0.80 % ± 0.14           | 0.11 % ± 0.06 | 4,352          |
| 2022 | 0.82 % ± 0.12           | 0.11 % ± 0.04 | 15,456         |
| 2023 | 1.21 % ± 0.15           | 0.21 % ± 0.06 | 22,264         |
| 2024 | 0.87 % ± 0.12           | 0.24 % ± 0.06 | 22,175         |
| 2025 | 1.23 % ± 0.16           | 0.48 % ± 0.12 | 27,102         |

- Police reports were six times higher in 2023 than in 2019. The survey shows
  the same share of people extorted in both years. Do not read the jump of
  reports in 2022 as a jump in extortion.
- The reports climbed month by month, from 328 in July 2021 to 2,051 in November
  2022, in every department. Street loans are the likeliest cause, not a proven
  one. [InSight Crime](https://insightcrime.org/es/?p=272206) blames them, and
  says the ministry's platform got six times more reports about them in 2023
  than about all other extortion. No source found mentions a change in how the
  police record it.
- The survey cannot settle that cause. No edition from 2019 to 2025 asks about
  loans or lenders, and it asks how the victim was contacted only from 2024.
- The survey covers people in cities. It misses extortion that a company or a
  transport line reports, so the two can differ.
- The fraud rate of each year from 2019 to 2023 is within 0.1 points of the
  published one.
- The 2018 file cannot be used: its weights are corrupt and most answers are
  blank.

A row describes a person. Publish totals only.

### Police operations do not explain the extortion reports

The Ministerio del Interior publishes police operations by police region and
month. On 2026-12-25 they were compared with extortion reports in 25 regions
from January 2023 to November 2026. The comparison removes the level and the
straight-line trend of each region, and what all regions share each month.

- Guns seized, gangs broken up and number of operations show no link with
  reports, from three months before to three months after.
- Regions report slightly less extortion when arrests are higher: 10 % more
  arrests go with about 2 % fewer reports. The link is as strong with arrests
  made three months after the reports, so it is not a sign that arrests work.
- Reports are not extortions, and police go where crime rises. The test cannot
  show that operations have no effect.

### Station officers do not follow the killings

The same ministry publishes the number of officers by unit, district and month.
On 2026-12-25 the officers of neighbourhood stations (`COMISARÍAS BÁSICAS`,
about 50,000 of 136,000) were compared with police reports and press cases in
the 295 districts with 20,000 people or more, from January 2025 to
November 2026.

- There are 1.27 station officers per 1,000 people: 0.96 in Lima and Callao and
  1.49 elsewhere. Villa El Salvador (0.36) and San Martín de Porres (0.39) have
  the fewest among districts over 100,000 people.
- Officers per person have no link with killings in the press (rank correlation
  -0.04) or extortion reports (0.07). They go with theft reports (0.37).
- The fifth of the districts with the fewest officers per person holds 39 % of
  the people, 19 % of the station officers and about 43 % of the killings.
- This compares places at one time. It cannot show that more officers reduce
  crime. People file reports at stations, and city centres have many visitors.
- Other units are left out: their district is where they are based, not where
  they work. The rows of October 2026 repeat those of September.

## Turned down or deferred

On 2026-12-25 the 3,658 dataset names of the open data catalog were searched for
crime words and 24 datasets were opened. The table has those worth knowing.

| Source                  | What was measured                       | Why not                                                                                 |
| ----------------------- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| Police personnel        | By district and month, 2025 and 2026    | No use on the site. See "Station officers do not follow the killings".                  |
| ENAPRES indicators      | By department and year, 2013 to 2024    | Usable. Deferred: victims, robbery, fraud and trust, but no extortion.                  |
| Municipal patrol logs   | Eight municipalities and Callao         | Local, old or mostly minor incidents. Some hold phone numbers or name people.           |
| Prosecutor flagrancy    | First rows                              | The place is the prosecutor's seat.                                                     |
| Piura warrants, intake  | First rows                              | One row per person, with birth dates. The place is the court's seat.                    |
| SUCAMEC gun cards       | 2016 to 2022                            | It ends in 2022.                                                                        |
| MPFN reported offences  | Counts by prosecution district and year | The district is the prosecutor's seat, not the place of the event. It cannot be mapped. |
| Forensic institute      | Services by prosecution district, year  | It has no month and no district.                                                        |
| Femicides, CEM centres  | First rows of one of the nine files     | The rows seen give a department and a year. The files need joining.                     |
| Missing persons reports | By district and month, 2019 to 2025     | Usable. Deferred: it is not a crime the news cases count.                               |
| Trafficking reports     | By district and month, 2017 to 2025     | Usable. Deferred: the news has few cases to compare.                                    |
| Police operations       | Arrests and guns by unit and month      | No use found. See "Police operations do not explain the extortion reports".             |
| OSIPTEL stolen phones   | Reports by hour since 2017              | It has no place.                                                                        |
| INEI Datacrim           | Point layer, one per report             | Every `/query` timed out. Unverified.                                                   |
| SUNAT taxpayer register | 394 MB zip                              | No licence. A geocoder placed the right district for 9 of 20 addresses.                 |
| Hand-made uMap maps     | 1,106 points with free text             | Needs the author's permission and mixes sources. Another lists victims' initials.       |
| GDELT                   | Four 15-minute files                    | No documents from a `.pe` domain.                                                       |
| Media Cloud             | One query                               | Needs a login and a key.                                                                |
| La República tag pages  | `robots.txt`                            | It bans `/*/tag/*` and `/*/pag/`. The collector reads its other listings.               |
| Canal N                 | Extortion tag                           | Six stories in two years.                                                               |
| La Lupa, Pro & Contra   | `robots.txt`                            | It turns away AI programs. So do El Sol del Cusco, Tumbes de Miércoles and Radio RSD.   |
| Radio Ilucán, Cultura   | `robots.txt`                            | Cutervo's and Huancavelica's stations turn away AI programs.                            |
| Radio Líder (Cajamarca) | Its stories since 2025                  | A few features and no crime news. So do Cajamarca Noticias and Caxamedia.               |
| Andina Radio, Chota     | Its stories since 2025                  | It stopped in November 2025, and most of its crime news is national.                    |
| Huancavelica Web        | `robots.txt`                            | It turns away AI programs. So does El Nuevo Diario (Cajamarca).                         |
| Chachapoyas Online      | Its sitemap                             | Most of its crime news is from Lima and abroad.                                         |
| Pregón (Apurímac)       | Story pages and RSS                     | It reuses its story numbers and lists only the last ones.                               |
| Chaski (Apurímac)       | Home page                               | It shows its stories only to a browser. So does Huachos (Huancavelica).                 |
| Facebook pages          | Searches for posts about local crimes   | Meta's terms ban automated collection without its permission. See below.                |

Much of the local crime news of Huancavelica and Cajamarca is only on Facebook.
On 2026-12-25 posts there told crimes the file did not have. Posts read in a
browser can be imported ([news.md](news.md#facebook-posts)). Do not read the
pages all the time with a signed-in browser: Meta's terms ban it, and Meta can
close the account. The permitted route for that is the
[Meta Content Library](https://developers.facebook.com/docs/content-library-and-api/get-access),
for academic and non-profit research institutions that apply. A Facebook page is
still a good way to find an outlet's own site, as with Ozono Televisión.

### Bus routes of Lima and Callao

The study of attacks near the ends of routes in [news.md](news.md) uses a file
of routes from the TuRuta app, with its consent. It has each company's routes,
stops and coordinates. Publish only totals drawn from it: keep the routes and
stops out of this repository, the site and the dataset. The
[TuRuta terms](https://sites.google.com/turuta.pe/tycturuta2021/home/) ban
copying its content without written permission, so do not query its server.

No open file with the ordinary routes was found on 2026-12-25:

| Source                    | What it has                                     | Why not                                                               |
| ------------------------- | ----------------------------------------------- | --------------------------------------------------------------------- |
| ATU's QR portal           | Metropolitano, corridors, Metro and AeroDirecto | Maps and stop lists as images. No ordinary routes and no coordinates. |
| ATU's digitised GTFS file | Routes digitised with Plaza Cívica              | No public copy was found.                                             |
| Miraflores route dataset  | An entry in the open data catalog               | The server it links to no longer exists.                              |

[Plaza Cívica](https://plazacivica-web.pages.dev/en/casos/digitalizacion-de-datos-de-transporte-urbano-en-lima-y-callao)
describes the GTFS file.

## Open questions

- The IGN and SUNAT terms give no explicit reuse licence. The site publishes
  simplified IGN polygons.
- The INPE layer exposes personal data. Whether to notify INPE is undecided.
- The Datacrim API could not be probed.
