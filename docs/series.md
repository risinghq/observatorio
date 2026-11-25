# Map series

The **Mapa** page shades police reports by district. It reads static files that
`pipelines/series` builds. The app does not compute series or store report rows
in the database.

## Sources

| File                | Source                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `sidpol*.json`      | SIDPOL police reports (Ministerio del Interior), one CSV per year on datosabiertos.gob.pe. |
| `population.json`   | Projected population on 30 June by district, from INEI (the 2018–2026 xlsx workbook).      |
| `districts.geojson` | IGN district boundaries (IDEP geoportal), simplified to about 200 m.                       |
| `turnos*.json`      | SIDPOL's live ArcGIS layer, counted by district, month and shift (docs/sources.md).        |

A report is not a proven crime. SIDPOL counts reports by the month they were
filed, not by the date of the event. The map's footnote says the same.

IGN stores 040101 (Arequipa) and 040126 (Yanahuara) without geometry.
`district_patch.geojson` brings those two polygons from OCHA's COD-AB release,
which uses the same boundaries. If another district arrives empty, the build
stops and names its ubigeo.

## File contract

Every ubigeo has six digits.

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

## Serving them

`GET /api/v1/series/:name` returns one file. The name must be `[a-z0-9-]+.json`
or `.geojson`; any other name gets a 404.

- Cloud: the R2 bucket `observatorio-series` (binding `SERIES`).
- Base: the `SERIES_DIR` folder (default `series`, relative to the working
  directory).

With no files, the map says the data is not loaded yet.

The series route needs no session, and its answers are publicly cacheable.
`/mapa` opens the map without a login, and `/mapa?modalidad=Extorsión` picks the
modality. The Worker serves `index.html` for that path because of
`not_found_handling` in `wrangler.toml`.

## Rebuild

```sh
mise run series        # downloads the three sources and writes app/series/
mise run series:push   # uploads app/series/ to the R2 bucket (indexes last)
```

`series:push` uploads `sidpol.json` and `turnos.json` last, so the web never
reads an index that points at files not yet uploaded. The `series` workflow runs
both steps on the 20th of each month, and by hand with `gh workflow run series`.
For a Base with no network, pass local copies:
`uv run python -m pipelines.series OUT --sidpol CSV_DIR --population pop.xlsx --districts districts.geojson`.
