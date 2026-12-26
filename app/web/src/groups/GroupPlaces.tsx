import { useContext, useMemo } from "react";

import type { Count, Summary } from "../api.ts";
import { LIMA_AND_CALLAO, rememberedArea } from "../area.ts";
import { formatCount, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { PlaceMap } from "../parts/PlaceMap.tsx";
import {
  areaCounts,
  areaName,
  inPlace,
  isDistrict,
  placeName,
  PlacesContext,
} from "../places.ts";
import { GoContext } from "../router.ts";
import { Bars } from "./Bars.tsx";
import css from "./GroupPlaces.module.css";
import { casesOf } from "./links.ts";

const FIRST = 8;
/** The part of the cases a place needs for the page to look only there. */
const MOST = 2 / 3;

/** Where the press puts the group's cases, near enough to tell its parts. */
export function GroupPlaces({
  group,
  summary,
  recent,
  days,
}: {
  group: number;
  summary: Summary;
  recent: Summary;
  /** The days `recent` covers. */
  days: number;
}) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  const byDistrict = useMemo(
    () => new Map(summary.places.filter(([code]) => isDistrict(code))),
    [summary.places],
  );
  const located = sum(summary.places);
  if (!located)
    return (
      <Part title="Dónde" aside={<Source of="prensa" />}>
        <p>Las noticias no dicen el lugar de sus casos.</p>
      </Part>
    );

  const focus = focusOf(summary.places);
  const areas = areaCounts(summary.places, focus);
  const lately = new Map(areaCounts(recent.places, focus));
  const inFocus = casesIn(summary.places, focus);
  // The story names the city and not which part of it.
  const vague = inFocus - sum(areas);
  const outside = located - inFocus;
  const unplaced = summary.total - located;
  const own = rememberedArea();
  const mine = casesIn(summary.places, own);
  return (
    <Part title="Dónde" aside={<Source of="prensa" />}>
      <p>
        {focus
          ? located === 1
            ? `Su único caso con lugar es de ${placeName(places, focus)}.`
            : `${formatCount(inFocus)} de ${formatCount(located)} casos con lugar son de ${placeName(places, focus)}.`
          : `En ${plural(areas.length, "departamento", "departamentos")}.`}
        {own && own !== focus && (
          <>
            {" "}
            En tu zona, {placeName(places, own)}:{" "}
            {mine ? (
              <Link to={casesOf(group, { place: own })}>
                {plural(mine, "caso", "casos")}
              </Link>
            ) : (
              "ninguno"
            )}
            .
          </>
        )}
      </p>
      {areas.length > 0 && (
        <div className={css.where}>
          <Bars
            rows={areas.slice(0, FIRST).map(([code, cases]) => ({
              key: code,
              name: areaName(places, code),
              cases,
              to: casesOf(group, { place: code }),
              note: noteOf(code),
            }))}
          >
            <p className="muted">
              {lately.size
                ? `Todos los casos y, debajo, los de los últimos ${days} días`
                : "Todos los casos"}
            </p>
          </Bars>
          {byDistrict.size > 0 && (
            <div className={css.map}>
              <PlaceMap
                place={focus}
                counts={byDistrict}
                caption="Casos por distrito"
                onPick={(place) =>
                  byDistrict.has(place) && go(casesOf(group, { place }))
                }
              />
            </div>
          )}
        </div>
      )}
      <p className="muted">
        {[
          areas.length > FIRST &&
            `Hay casos en ${plural(areas.length - FIRST, "lugar más", "lugares más")}.`,
          vague > 0 &&
            `Sin ${focus.length === 2 ? "provincia" : "distrito"} en las noticias: ${formatCount(vague)}.`,
          outside > 0 &&
            `Fuera de ${placeName(places, focus)}: ${formatCount(outside)}.`,
          unplaced > 0 && `Sin ningún lugar: ${formatCount(unplaced)}.`,
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
    </Part>
  );

  /** The latest cases of an area and, when it is large, its main districts. */
  function noteOf(code: string): string {
    const latest = lately.get(code);
    const districts = summary.places
      .filter(([district]) => district.length === 6 && district !== code)
      .filter(([district]) => inPlace(district, code))
      .slice(0, 3)
      .map(([district, n]) => `${places.get(district) ?? district} ${n}`);
    return [latest && `${formatCount(latest)} en ${days} días`, ...districts]
      .filter(Boolean)
      .join(" · ");
  }
}

const sum = (counts: Count[]): number =>
  counts.reduce((total, [, n]) => total + n, 0);

const casesIn = (counts: Count[], place: string): number =>
  sum(counts.filter(([code]) => inPlace(code, place)));

/** The smallest place with most of the cases, "" when they are spread out. */
function focusOf(counts: Count[]): string {
  const located = sum(counts);
  const provinces = counts.map(([code]) => code.slice(0, 4));
  const departments = counts.map(([code]) => code.slice(0, 2));
  // One city in two departments.
  const isLima = provinces.some((code) => LIMA_AND_CALLAO.includes(code));
  const candidates = [
    ...new Set(provinces.filter((code) => code.length === 4)),
    ...(isLima ? [LIMA_AND_CALLAO] : []),
    ...new Set(departments),
  ];
  return (
    candidates.find((place) => casesIn(counts, place) >= MOST * located) ?? ""
  );
}
