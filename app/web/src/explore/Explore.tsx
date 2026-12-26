import { useContext, useEffect, useId, useRef, useState } from "react";

import { hasRole, useApi, type GroupInfo, type Summary } from "../api.ts";
import type { User } from "../auth/session.ts";
import { FollowButton } from "../desk/FollowButton.tsx";
import { plural } from "../format.ts";
import { GroupEdit } from "../groups/GroupEdit.tsx";
import { Link } from "../Link.tsx";
import { setRange } from "../period.ts";
import { PlacesContext } from "../places.ts";
import { GoContext, queryString, withFilters, type Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import { ActList } from "./ActList.tsx";
import { Chosen, type Choice } from "./Chosen.tsx";
import { CrimePick } from "./CrimePick.tsx";
import { Download } from "./Download.tsx";
import css from "./Explore.module.css";
import { Facets } from "./Facets.tsx";
import { FilterSheet } from "./FilterSheet.tsx";
import { periodText } from "./finding.ts";
import { Heading } from "./Heading.tsx";
import { Overview } from "./Overview.tsx";
import { Period } from "./Period.tsx";
import { StoryList } from "./StoryList.tsx";
import { titleParts } from "./title.ts";
import { useMedia } from "./useMedia.ts";
import { Where } from "./Where.tsx";

const RESULTS = [
  { value: "casos", label: "Casos" },
  { value: "noticias", label: "Noticias" },
];

/**
 * The cases a search leaves. Every count is a filter and every filter is in the
 * address. The filters open beside the list, or over it on a phone.
 */
export function Explore({ query, me }: { query: Query; me: User }) {
  const go = useContext(GoContext);
  const places = useContext(PlacesContext);
  const wide = useMedia("(min-width: 60rem)");
  const panel = useId();
  const [filtering, setFiltering] = useState(false);
  const [counting, setCounting] = useState(false);
  const [editing, setEditing] = useState(false);

  const { ver, ...filters } = query;
  const { data, error, loading, reload } = useApi<Summary>(
    `/acts/summary${queryString(filters)}`,
  );
  const info = useApi<GroupInfo>(
    Number(filters.group) ? `/groups/${filters.group}` : null,
  );
  const stories = ver === "noticias" && !!filters.q;
  // The news search obeys the words and the period alone.
  const { q = "", days = "", from = "", to = "" } = filters;
  const shown = stories ? { q, days, from, to } : filters;

  const change = (values: Query) =>
    go({ page: "casos", query: withFilters(query, values) });
  /** The news obey none of these, so the cases come to the front. */
  const narrow = (values: Query) => {
    setEditing(false);
    change({ ver: "", ...values });
  };
  const clear = () => go({ page: "casos" });

  const period = periodText(shown);
  const choices: Choice[] = [
    ...titleParts(shown, info.data, data, places).map(({ filter, text }) => ({
      text,
      without: { [filter]: "" },
    })),
    ...(period ? [{ text: period, without: setRange() }] : []),
  ];
  const title = useFocusKept(JSON.stringify([query, loading]));

  const filterLists = data && (
    <>
      <Where
        counts={data.places}
        total={data.around}
        query={filters}
        onPick={(place) => narrow({ place })}
      />
      <Facets summary={data} query={filters} onPick={narrow} />
    </>
  );
  const overview = data && !stories && (
    <div className={css.overview} aria-busy={loading}>
      <Overview
        summary={data}
        query={filters}
        onPeriod={change}
        onPick={narrow}
      />
    </div>
  );
  return (
    <div className={css.page}>
      <Heading
        titleRef={title}
        query={shown}
        info={stories ? null : info.data}
        // While it counts, `data` is still that of other filters.
        summary={stories || loading ? null : data}
        stories={stories}
        change={change}
        onEdit={
          info.data && hasRole(me, "analyst")
            ? () => setEditing(!editing)
            : undefined
        }
      />
      {editing && info.data && (
        <GroupEdit
          key={info.data.group.id}
          info={info.data}
          onDone={(to) => {
            if (to !== info.data?.group.id)
              return narrow({ group: String(to) });
            info.reload();
            reload();
          }}
        />
      )}

      <div className={css.controls}>
        <div className={css.tools}>
          {wide && <Period query={query} change={change} />}
          {wide && !stories && <CrimePick query={query} change={narrow} />}
          {!(wide && stories) && (
            <button
              type="button"
              aria-expanded={filtering}
              aria-controls={wide ? panel : undefined}
              onClick={() => setFiltering(!filtering)}
            >
              {wide ? "Más filtros" : "Filtros"}
            </button>
          )}
          {!stories && (
            <div className={css.uses}>
              <FollowButton query={filters} />
              <Download query={filters} />
              <Link
                to={{ page: "lugares", query: { place: filters.place ?? "" } }}
              >
                Ver en el mapa
              </Link>
            </div>
          )}
        </div>
        <Chosen
          choices={choices}
          onRemove={(without) =>
            stories && !("q" in without) ? change(without) : narrow(without)
          }
          onClear={clear}
        />
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {wide
        ? overview
        : overview && (
            <details
              className={css.figures}
              onToggle={(event) => setCounting(event.currentTarget.open)}
            >
              <summary>Casos por mes, delitos y denuncias</summary>
              {/* Months scrolls to the latest when it appears, so not before. */}
              {counting && overview}
            </details>
          )}

      <div className={css.columns}>
        {wide && filtering && !stories && (
          <aside
            id={panel}
            className={css.panel}
            aria-label="Filtros"
            aria-busy={loading}
          >
            {filterLists}
          </aside>
        )}
        <section className={css.list} aria-label="Resultados">
          {filters.q && (
            <Segmented
              label="Buscar en"
              options={RESULTS}
              value={stories ? "noticias" : "casos"}
              onPick={(v) => change({ ver: v === "noticias" ? v : "" })}
            />
          )}
          {stories ? (
            <StoryList query={filters} />
          ) : (
            <ActList
              query={filters}
              onClear={choices.length ? clear : undefined}
            />
          )}
        </section>
      </div>
      <p className={css.caution}>
        Lo que dice una noticia no prueba la responsabilidad de nadie.
      </p>

      {!wide && filtering && (
        <FilterSheet
          done={
            loading || !data || stories
              ? "Ver la lista"
              : `Ver ${plural(data.total, "caso", "casos")}`
          }
          onClose={() => setFiltering(false)}
        >
          <Period query={query} change={change} />
          {filterLists}
        </FilterSheet>
      )}
    </div>
  );
}

/**
 * The title, which takes the focus of a control that left with its filter. Any
 * new `state` may take one away.
 */
function useFocusKept(state: string) {
  const title = useRef<HTMLHeadingElement>(null);
  const seen = useRef(state);

  useEffect(() => {
    if (seen.current === state) return;
    seen.current = state;
    if (document.activeElement === document.body)
      title.current?.focus({ preventScroll: true });
  }, [state]);

  return title;
}
