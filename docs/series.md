# Official series

**Denuncias oficiales** shades police reports by district, and **Cobertura de la
prensa** sets the news beside the official homicides. **Lugares** gives the
extortion reports of a place and the districts whose reports jumped. All three
read static files that `pipelines/series` builds. The app stores no report rows
in the database.

## Sources

| File                | Source                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| `sidpol*.json`      | SIDPOL police reports (Ministerio del Interior), one CSV per year on datosabiertos.gob.pe.         |
| `population.json`   | Projected population on 30 June by district, from INEI (the 2018–2026 xlsx workbook).              |
| `districts.geojson` | IGN district boundaries (IDEP geoportal), simplified to about 200 m.                               |
| `turnos*.json`      | SIDPOL's live ArcGIS layer, counted by district, month and shift (docs/sources.md).                |
| `homicides.json`    | CEIC homicides by province and SINADEF homicides by home department, both on datosabiertos.gob.pe. |

A report is not a proven crime. SIDPOL counts reports by the month they were
filed, not by the date of the event. The map's footnote says the same.

IGN stores 040101 (Arequipa) and 040126 (Yanahuara) without geometry.
`district_patch.geojson` brings those two polygons from OCHA's COD-AB release,
which uses the same boundaries. If another district arrives empty, the build
stops and names its ubigeo.

## File contract

Every ubigeo has six digits, except in `homicides.json`.

- `sidpol.json` is the index. It holds `built` (the build date), `months` (the
  shared `YYYY-MM` axis, with no gaps) and `modalities` (`name`, `file`,
  `total`), ordered by total, largest first.
- `sidpol-<modality>.json` is `{"rows": {ubigeo: [count per month]}}`, aligned
  to `months`. A district with no reports in the modality is left out.
- `population.json` is `{"years": [...], "rows": {ubigeo: [people|null]}}`.
  `null` marks a year before the district existed. It holds only districts that
  are on the map.
- `districts.geojson` has one feature per district with `ubigeo`, `nombre`,
  `provincia` and `departamento`. Names are in title case ("San Juan de
  Lurigancho"). IGN publishes them in capitals without accents.
- `turnos.json` is the shift index: `built`, `months` (the layer's own span,
  shorter than `sidpol.json`'s), `shifts` (`madrugada`, `mañana`, `tarde`,
  `noche`) and `modalities` (`name`, `file`). Months count by the date of the
  event, not of the report.
- `turnos-<modality>.json` is
  `{"rows": {ubigeo: [[count per shift] per month]}}`. A cell under 5 reports is
  0: the pipeline asks the layer only for cells of 5 or more, so a small count
  never leaves the server. The pipeline sends only statistics queries, never
  rows or geometry.

- `homicides.json` holds `built` and two counts, each with `years` and
  `rows: {ubigeo: [count per year]}`. `ceic` counts by the province of the crime
  (four digits). `sinadef` counts by the department where the dead lived (two
  digits), and its `through` is the last day on file. A place with no homicide
  in any year is left out. The pipeline reads the death records as a stream and
  writes only these sums, never a row.

The shift files are optional. Without them the map hides the shift split.
`--no-shifts` builds the other files alone.

## How the web reads these files

- The rate is the period's reports per 100,000 people. It uses the population of
  the period's last year, or of the nearest earlier year.
- Under 5 reports there is no rate, and the district is grey.
- The colours are five quantile breaks over the districts that have a value.
- The shift split sums the months that the chosen period shares with
  `turnos.json`. When they share none, the card says which months the split
  covers.

## Districts on the rise

**Suben más de lo normal**, in Lugares, lists the districts whose extortion
reports jumped. `app/web/src/rising/rises.ts` holds the rule. It takes the
reports of the last 3 months and the ones the district would have with the share
of the country's reports it had in the 12 months before. A district enters with
at least 10 reports, 1.5 times the expected ones, and an excess of 4 times the
square root of the expected count. The share takes out changes of the whole
country.

A jump tends to last. "Held" means that the next 3 months had at least 1.25
times the expected reports:

| Districts, 2023 to 2026 | Held |
| ----------------------- | ---- |
| With an alert           | 79 % |
| In general              | 24 % |

The rule gives 9 alerts a month, 4 of them new. Of all alerts, 80 % are outside
the 20 districts with most reports, so a ranking by total misses them. The page
measures its own record over the last 12 months it can judge, and compares it
with districts of 10 or more reports and no alert.

The thresholds were chosen on the same years that the table covers. Robbery
holds less often, so the page leaves it out. A jump does not pass to the
districts within 10 km: from 2023, neighbours rise as often as any other
district.

A jump can also mean that more people report. The survey in
[sources.md](sources.md) shows that reports and extortion can part ways.

## Serving them

`GET /api/v1/series/:name` returns one file. The name must be `[a-z0-9-]+.json`
or `.geojson`; any other name gets a 404.

It reads them from `SERIES_DIR`. With no files, the map says the data is not
loaded yet.

The series route needs no session, and its answers are publicly cacheable.
`/mapa` opens the map without a login, and `/mapa?modalidad=Extorsión` picks the
modality.

## Rebuild

```sh
mise run series   # downloads the sources and writes app/series/
```

The host rebuilds its own files every month ([deploy.md](deploy.md)). To build
from local copies:
`uv run python -m pipelines.series OUT --sidpol CSV_DIR --population pop.xlsx --districts districts.geojson --ceic indicators.csv --sinadef deaths.csv`.
