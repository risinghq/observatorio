import { useContext, useState } from "react";

import { hasRole, useApi, type GroupInfo, type Summary } from "../api.ts";
import type { User } from "../auth/session.ts";
import { FollowButton } from "../desk/FollowButton.tsx";
import { GroupEdit } from "../groups/GroupEdit.tsx";
import { GoContext, queryString, withFilters, type Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import { ActList } from "./ActList.tsx";
import { Changes } from "./Changes.tsx";
import css from "./Explore.module.css";
import { Download } from "./Download.tsx";
import { Facets } from "./Facets.tsx";
import { Heading } from "./Heading.tsx";
import { HowMuch } from "./HowMuch.tsx";
import { Months } from "./Months.tsx";
import { StoryList } from "./StoryList.tsx";
import { useMedia } from "./useMedia.ts";
import { Where } from "./Where.tsx";

type View = "lista" | "filtros";
const VIEWS: { value: View; label: string }[] = [
  { value: "lista", label: "Hechos" },
  { value: "filtros", label: "Lugares y grupos" },
];

/**
 * Who acts, where and in what. Every count is a filter and every filter is in
 * the address. A narrow screen shows the filters or the list, not both.
 */
export function Explore({ query, me }: { query: Query; me: User }) {
  const go = useContext(GoContext);
  const wide = useMedia("(min-width: 72rem)");
  const [view, setView] = useState<View>("lista");
  const [editing, setEditing] = useState(false);

  const { ver, ...filters } = query;
  const filter = queryString(filters);
  const { data, error, loading, reload } = useApi<Summary>(
    `/acts/summary${filter}`,
  );
  const info = useApi<GroupInfo>(
    Number(filters.group) ? `/groups/${filters.group}` : null,
  );
  const group = info.data?.group;

  const change = (values: Query) =>
    go({ page: "explorar", query: withFilters(query, values) });
  /** Only the list of acts obeys these, so it comes to the front. */
  const narrow = (values: Query) => {
    setEditing(false);
    change({ ver: "", ...values });
  };
  const shows = (v: View) => wide || view === v;
  const stories = ver === "noticias" && filters.q;
  const { days = "", from = "", to = "" } = filters;

  return (
    <>
      <Heading
        // The news search obeys the words and the period alone.
        query={stories ? { q: stories, days, from, to } : filters}
        info={stories ? null : info.data}
        summary={stories ? null : data}
        counting={loading && !stories}
        change={change}
        onEdit={
          group && hasRole(me, "analyst")
            ? () => setEditing(!editing)
            : undefined
        }
      >
        {!stories && <FollowButton query={filters} />}
        {wide && <Download query={filters} />}
      </Heading>
      {editing && info.data && (
        <GroupEdit
          key={info.data.group.id}
          info={info.data}
          onDone={(to) => {
            if (to !== group?.id) return narrow({ group: String(to) });
            info.reload();
            reload();
          }}
        />
      )}
      {!wide && (
        <div className={css.views}>
          <Segmented
            label="Ver"
            options={VIEWS}
            value={view}
            onPick={setView}
          />
          <Download query={filters} />
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className={css.columns} aria-busy={loading}>
        {shows("filtros") && data && (
          <aside aria-label="Lugares">
            <Where
              counts={data.places}
              total={data.around}
              query={filters}
              onPick={(place) => narrow({ place })}
            />
          </aside>
        )}
        {shows("filtros") && data && (
          <aside className={css.facets} aria-label="Grupos y delitos">
            <Facets summary={data} query={filters} onPick={narrow} />
          </aside>
        )}
        {shows("lista") && (
          <section className={css.list} aria-label="Hechos y noticias">
            {data && !stories && (
              <div className={css.counts}>
                <HowMuch query={filters} />
                <Changes summary={data} query={filters} onPick={narrow} />
                <Months counts={data.months} query={filters} onPick={change} />
              </div>
            )}
            {filters.q && (
              <Segmented
                label="Resultados"
                options={[
                  { value: "hechos", label: "Hechos" },
                  { value: "noticias", label: "Noticias" },
                ]}
                value={stories ? "noticias" : "hechos"}
                onPick={(v) => change({ ver: v === "noticias" ? v : "" })}
              />
            )}
            {stories ? (
              <StoryList query={filters} />
            ) : (
              <ActList
                query={filters}
                onClear={filter ? () => go({ page: "explorar" }) : undefined}
              />
            )}
          </section>
        )}
      </div>
      <p className={css.caution}>
        Lo que dice una noticia no prueba la responsabilidad de nadie.
      </p>
    </>
  );
}
