# Sources

This document records how the project finds and judges a data source, which
sources it uses, and which it measured and turned down. Read it before adding a
source. [series.md](series.md) holds the file contract for the sources the map
already uses, and [harvest.md](harvest.md) holds the news flow.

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
allow-list of columns and only aggregates are published. The privacy rules are
in the Manual page of the app.

## Sources in use

| Source                                       | What it gives                                 | Licence                                | Where                          |
| -------------------------------------------- | --------------------------------------------- | -------------------------------------- | ------------------------------ |
| SIDPOL report CSVs (Ministerio del Interior) | Police reports by district and month          | ODC-BY                                 | `mise run series`              |
| SIDPOL ArcGIS layer                          | Reports by district, month and shift          | Same records as the ODC-BY CSVs        | `mise run series` (`turnos*`)  |
| INEI population projections                  | Population by district and year, for the rate | Reference data; cite INEI              | `mise run series`              |
| IGN district boundaries (IDEP geoportal)     | Polygons of the 1,891 districts               | No explicit reuse licence in the terms | `mise run series`              |
| News feeds                                   | Events with a date and a place in the text    | Each site sets its own                 | `bun run harvest`, Fuentes tab |

## Not ported

The extortion study (datos-extorsion-peru) used these. The Mapa leaves them out
because none of them gives a figure for every district.

| Source                       | What it gives                                             | Why the Mapa leaves it out                                                       |
| ---------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Gobierno Regional del Callao | Victim sex, age and occupation, one province              | One province out of 196. A national map would show it as the only data.          |
| Piura judicial district      | Sentences by year, court province and offence             | The place is the court's seat, not the event. It records sentences, not reports. |
| INPE inmate layer            | Inmate profile by home district                           | It exposes names and ID numbers, has no licence and has no time field.           |
| INEI ENAPRES microdata       | National urban share of extortion victims who reported it | One national figure, not a district series. The terms could not be read.         |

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

## Turned down or deferred

| Source                  | What was measured                       | Why not                                                                                 |
| ----------------------- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| MPFN reported offences  | Counts by prosecution district and year | The district is the prosecutor's seat, not the place of the event. It cannot be mapped. |
| INEI Datacrim           | Point layer, one per report             | Every `/query` timed out. Unverified.                                                   |
| SUNAT taxpayer register | 394 MB zip                              | No licence. A geocoder placed the right district for 9 of 20 addresses.                 |
| Hand-made uMap maps     | 1,106 points with free text             | Needs the author's permission and mixes sources. Another lists victims' initials.       |
| GDELT                   | Four 15-minute files                    | No documents from a `.pe` domain.                                                       |
| Media Cloud             | One query                               | Needs a login and a key.                                                                |
| Perú21 tag pages        | Tag pages                               | HTTP 429 on page 7. Stopped.                                                            |
| La República tag pages  | `robots.txt`                            | It bans `/*/tag/*` and `/*/pag/`. The harvest reads its feed instead.                   |
| Canal N                 | Extortion tag                           | Six stories in two years.                                                               |

## Open questions

- The IGN and SUNAT terms give no explicit reuse licence. The site publishes
  simplified IGN polygons.
- The INPE layer exposes personal data. Whether to notify INPE is undecided.
- The Datacrim API could not be probed.
