import { useContext } from "react";

import { useApi, type FollowUp, type Patterns, type Summary } from "../api.ts";
import { rememberedArea } from "../area.ts";
import { formatCount, plural, targetName } from "../format.ts";
import { Link } from "../Link.tsx";
import { monthName } from "../map/data.ts";
import { Heading, Source } from "../parts/Heading.tsx";
import { MonthBars } from "../parts/MonthBars.tsx";
import { Part } from "../parts/Part.tsx";
import { Tally } from "../patterns/Tally.tsx";
import { inPlace, isDistrict, placeName, PlacesContext } from "../places.ts";
import { RECENT } from "../rising/rises.ts";
import type { Rising, useRising } from "../rising/useRising.ts";
import { GoContext, queryString } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import { Accused } from "./Accused.tsx";
import { DayParts, type DayRow } from "./DayParts.tsx";
import { LatestCases } from "./LatestCases.tsx";
import css from "./PlaceAnswers.module.css";
import { PoliceRank } from "./PoliceRank.tsx";
import { PressRank } from "./PressRank.tsx";
import { usePoliceShifts } from "./usePoliceShifts.ts";

const MONTHS_SHOWN = 24;
const DAYS = "180";

/** Everything known of one place, from the news and from the police. */
export function PlaceAnswers({
  place,
  ver,
  police,
}: {
  place: string;
  ver: string;
  police: ReturnType<typeof useRising>;
}) {
  const go = useContext(GoContext);
  const filters = { place, days: DAYS };
  const { data: summary, error } = useApi<Summary>(
    `/acts/summary${queryString(filters)}`,
  );
  const { data: patterns } = useApi<Patterns>(
    `/acts/patterns${queryString(filters)}`,
  );
  const reports = police.data && reportsOf(police.data, place);

  return (
    <div className={css.answers}>
      <PlaceHeading place={place} ver={ver}>
        <div className={css.figures}>
          <p>
            <Source of="prensa" />
            <b>{summary ? formatCount(summary.total) : "…"}</b>
            <small>{summary?.total === 1 ? "caso" : "casos"} en 6 meses</small>
          </p>
          <p>
            <Source of="policia" />
            <b>{reports ? formatCount(reports.recent) : "…"}</b>
            <small>
              {police.data && reports
                ? `de extorsión, ${monthName(police.data.from)} a ${monthName(police.data.to)}. Antes, ${formatCount(reports.before)}`
                : "de extorsión"}
            </small>
          </p>
        </div>
        <div className={css.unprinted}>
          <Segmented
            label="Qué muestra el mapa"
            options={[
              { value: "", label: "Casos en las noticias" },
              { value: "denuncias", label: "Denuncias de extorsión" },
            ]}
            value={ver}
            onPick={(value) =>
              go({ page: "lugares", query: { place, ver: value } })
            }
          />
        </div>
      </PlaceHeading>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!isDistrict(place) &&
        (ver ? (
          <PoliceRank place={place} police={police} />
        ) : (
          <PressRank place={place} />
        ))}

      {reports && police.data && (
        <Part
          title="Denuncias de extorsión al mes"
          aside={<Source of="policia" />}
        >
          <MonthBars
            of="policia"
            months={police.data.months.slice(-MONTHS_SHOWN)}
            counts={reports.byMonth.slice(-MONTHS_SHOWN)}
            recent={RECENT}
          />
        </Part>
      )}

      <Hours place={place} press={patterns?.shifts ?? null} />

      {summary && summary.targets.length > 0 && (
        <Part title="A quién atacan" aside={<Source of="prensa" />}>
          <Tally
            counts={summary.targets}
            filter="target"
            name={targetName}
            filters={filters}
          />
        </Part>
      )}
      {summary && <Accused groups={summary.groups} place={place} />}
      <LatestCases place={place} total={summary?.total ?? null} />
      <More place={place} />
    </div>
  );
}

function PlaceHeading({
  place,
  ver,
  children,
}: {
  place: string;
  ver: string;
  children: React.ReactNode;
}) {
  const places = useContext(PlacesContext);
  const up = placeAbove(place);
  return (
    <Heading title={place ? placeName(places, place) : "Todo el país"}>
      {up !== null && (
        <p className={css.links}>
          <Link to={{ page: "lugares", query: { place: up, ver } }}>
            Volver a {up ? placeName(places, up) : "todo el país"}
          </Link>
        </p>
      )}
      {children}
    </Heading>
  );
}

/** The larger place to go back to: the reader's own area when it holds this. */
function placeAbove(place: string): string | null {
  if (!place) return null;
  const area = rememberedArea();
  if (area && area !== place && inPlace(place, area)) return area;
  return place.includes(",") ? "" : place.slice(0, -2);
}

function Hours({ place, press }: { place: string; press: number[] | null }) {
  const police = usePoliceShifts(place);
  const rows: DayRow[] = [];
  if (press) rows.push({ of: "prensa", counts: press });
  if (police) rows.push({ of: "policia", counts: police.counts });
  if (!rows.length) return null;

  return (
    <Part title="A qué hora">
      <DayParts rows={rows} />
      <p className="muted">
        Las noticias son de los últimos 6 meses y solo cuentan los casos
        violentos con hora.
        {police &&
          ` Denuncias de extorsión de ${monthName(police.from)} a ${monthName(police.to)}: muchas amenazas llegan por teléfono, y de día.`}
      </p>
    </Part>
  );
}

function More({ place }: { place: string }) {
  const { data } = useApi<FollowUp>(`/follow-up${queryString({ place })}`);
  const caring = data?.victims.filter(({ care }) => care.state === "ahora");
  return (
    <p className={css.links}>
      <Link to={{ page: "seguimiento", query: { place } }}>
        {caring?.length
          ? plural(caring.length, "víctima en cuidado", "víctimas en cuidado")
          : "Víctimas del último mes"}
      </Link>
      <Link to={{ page: "victimas", query: { place } }}>
        Víctimas y horas en detalle
      </Link>
      <Link to={{ page: "cobertura", query: { place: place.slice(0, 2) } }}>
        Cuánto cubre la prensa
      </Link>
    </p>
  );
}

/** Reports of a place by month, in the last months and in those before. */
function reportsOf({ rows, months }: Rising, place: string) {
  const byMonth = months.map(() => 0);
  for (const [ubigeo, row] of Object.entries(rows))
    if (inPlace(ubigeo, place)) row.forEach((n, at) => (byMonth[at]! += n));

  const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
  return {
    byMonth,
    recent: sum(byMonth.slice(-RECENT)),
    before: sum(byMonth.slice(-2 * RECENT, -RECENT)),
  };
}
