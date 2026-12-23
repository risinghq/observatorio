import { useContext, useState } from "react";

import {
  hasRole,
  useApi,
  type Count,
  type Group,
  type GroupInfo,
  type Summary,
} from "../api.ts";
import type { User } from "../auth/session.ts";
import { crimeName, stateName, targetName } from "../format.ts";
import { GroupEdit } from "../groups/GroupEdit.tsx";
import { placeName, PlacesContext, type Places } from "../places.ts";
import { GoContext, queryString, type Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import { ActList } from "./ActList.tsx";
import { Changes } from "./Changes.tsx";
import css from "./Explore.module.css";
import { Download } from "./Download.tsx";
import { Facet } from "./Facet.tsx";
import { Heading } from "./Heading.tsx";
import { Months } from "./Months.tsx";
import { StoryList } from "./StoryList.tsx";
import { useMedia } from "./useMedia.ts";
import { Where } from "./Where.tsx";

type View = "lista" | "filtros" | "mapa";
const VIEWS: { value: View; label: string }[] = [
  { value: "lista", label: "Hechos" },
  { value: "filtros", label: "Grupos y delitos" },
  { value: "mapa", label: "Mapa" },
];

/**
 * Who acts, where and in what. Every count is a filter and every filter is in
 * the address. A screen too narrow for the three columns shows one at a time.
 */
export function Explore({ query, me }: { query: Query; me: User }) {
  const go = useContext(GoContext);
  const places = useContext(PlacesContext);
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
    go({ page: "inicio", query: { ...query, ...values } });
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
        change={change}
        onEdit={
          group && hasRole(me, "analyst")
            ? () => setEditing(!editing)
            : undefined
        }
      >
        {wide && <Download filter={filter} />}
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
          <Download filter={filter} />
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className={css.columns} aria-busy={loading}>
        {shows("filtros") && data && (
          <aside className={css.facets} aria-label="Grupos y delitos">
            <Facet
              title={group ? "Aparece junto a" : "Grupos"}
              rows={data.groups
                .filter((g) => g.id !== group?.id)
                .map((g) => ({
                  value: String(g.id),
                  label: g.name,
                  note: group
                    ? g.rival > 0 && "Como rival"
                    : groupNote(g, places),
                  count: g.acts + g.mentions,
                }))}
              onPick={(id) => narrow({ group: id })}
            />
            <Facet
              title="Delitos"
              rows={otherLast(data.crimes).map(([value, count]) => ({
                value,
                label: crimeName(value),
                count,
              }))}
              chosen={filters.crime}
              onPick={(crime) => narrow({ crime })}
            />
            <Facet
              title="Estado del caso"
              rows={data.states.map(([value, count]) => ({
                value,
                label: stateName(value),
                count,
              }))}
              chosen={filters.state}
              onPick={(state) => narrow({ state })}
            />
            <Facet
              title="Víctimas"
              rows={data.targets.map(([value, count]) => ({
                value,
                label: targetName(value),
                count,
              }))}
              chosen={filters.target}
              onPick={(target) => narrow({ target })}
            />
          </aside>
        )}
        {shows("lista") && (
          <section className={css.list} aria-label="Hechos y noticias">
            {data && !stories && (
              <>
                <Changes summary={data} query={filters} onPick={narrow} />
                <Months counts={data.months} query={filters} onPick={change} />
              </>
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
                onClear={filter ? () => go({ page: "inicio" }) : undefined}
              />
            )}
          </section>
        )}
        {shows("mapa") && (
          <aside className={css.where} aria-label="Lugares">
            <Where
              counts={data?.places ?? null}
              total={data?.around ?? 0}
              query={filters}
              onPick={(place) => narrow({ place })}
            />
          </aside>
        )}
      </div>
      <p className={css.caution}>
        Lo que dice una noticia no prueba la responsabilidad de nadie.
      </p>
    </>
  );
}

/** "Otro delito" says the least, however many acts it holds. */
const otherLast = (crimes: Count[]): Count[] => [
  ...crimes.filter(([crime]) => crime !== "otro"),
  ...crimes.filter(([crime]) => crime === "otro"),
];

/** "Extorsión en Trujillo": what the group mostly does, and where. */
const groupNote = ({ crime, place }: Group, places: Places): string =>
  crimeName(crime) + (place ? ` en ${placeName(places, place, place)}` : "");
