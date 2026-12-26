import { useContext } from "react";

import { useApi, type GroupTrends } from "../api.ts";
import { CrimePick } from "../explore/CrimePick.tsx";
import { titleParts } from "../explore/title.ts";
import { formatDay, plural } from "../format.ts";
import { Heading, Method, Source } from "../parts/Heading.tsx";
import { PlacesContext } from "../places.ts";
import { GoContext, queryString, withFilters, type Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import { BackingKey } from "./Backing.tsx";
import { Failed } from "./Failed.tsx";
import { KnownGroups, NewNames } from "./GroupLists.tsx";
import css from "./GroupsPage.module.css";
import { GroupColumns } from "./GroupTable.tsx";
import { isRising } from "./trend.ts";

const PERIODS = ["30", "90", "180"].map((value) => ({
  value,
  label: `${value} días`,
}));
const USUAL = "90";

/** Which groups the press names for the first time, and which it names more. */
export function GroupsPage({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  const { place = "", crime = "" } = query;
  const days = PERIODS.some((p) => p.value === query.days)
    ? query.days!
    : USUAL;
  const { data, error, loading, reload } = useApi<GroupTrends>(
    `/groups/trends${queryString({ place, crime, days })}`,
  );

  const filters = { place, crime };
  const about = titleParts(filters, null, null, places)
    .map((p) => p.text)
    .join(", ");
  const change = (values: Query) =>
    go({ page: "grupos", query: withFilters({ ...filters, days }, values) });

  return (
    <div className={css.page}>
      <Heading title={data ? listTitle(data) : "Grupos"}>
        <p>
          {about || "Todo el Perú"}, últimos {days} días. Que la prensa acuse a
          un grupo no prueba que sea responsable.
        </p>
        {data && <HowCounted trends={data} days={days} />}
      </Heading>

      <div className={css.controls}>
        <Segmented
          label="Periodo"
          options={PERIODS}
          value={days}
          onPick={(value) => change({ days: value })}
        />
        <CrimePick query={query} change={change} />
        <BackingKey />
        <Source of="prensa" />
      </div>

      {error ? (
        <Failed error={error} retry={reload} />
      ) : !data ? (
        <p className="empty">Cargando…</p>
      ) : (
        <div className={css.lists} aria-busy={loading}>
          <Lists trends={data} place={place} />
          <Uneven outlets={data.uneven} />
        </div>
      )}
    </div>
  );
}

function HowCounted({ trends, days }: { trends: GroupTrends; days: string }) {
  return (
    <Method>
      <p>
        Contamos los casos entre el {formatDay(trends.now.from)} y el{" "}
        {formatDay(trends.now.to)} en que la prensa acusa al grupo, y los
        comparamos con los {days} días anteriores, desde el{" "}
        {formatDay(trends.before.from)}. Entran los grupos con dos casos o más.
        Son noticias, no todos los delitos.
      </p>
      <p>
        Decimos que un grupo sube solo si la diferencia es más del doble de lo
        que daría la casualidad, con diez casos o más. No avisamos cuando un
        número baja: las noticias de los últimos días todavía se están leyendo.
      </p>
    </Method>
  );
}

function Lists({ trends, place }: { trends: GroupTrends; place: string }) {
  const { fresh, active } = trends;
  if (!fresh.length && !active.length)
    return (
      <p className="empty">
        Ningún grupo tiene dos casos o más aquí en estos días. Prueba con más
        días, con todos los delitos o con una zona más grande.
      </p>
    );

  const most = Math.max(
    ...fresh.map((g) => g.acts),
    ...active.flatMap((g) => [g.now, g.before]),
  );
  return (
    <div>
      <GroupColumns />
      <KnownGroups
        title="Suben"
        groups={active.filter(isRising)}
        most={most}
        within={place}
      />
      <NewNames groups={fresh} most={most} within={place} />
      <KnownGroups
        title="Ya conocidos"
        note="Primero los que más aumentan. En estos, la diferencia puede ser casualidad."
        groups={active.filter((g) => !isRising(g))}
        most={most}
        within={place}
      />
    </div>
  );
}

function Uneven({ outlets }: { outlets: string[] }) {
  if (!outlets.length) return null;
  return (
    <details className={css.uneven}>
      <summary>Medios que no cuentan en esta página ({outlets.length})</summary>
      <p>
        Leímos muchas más noticias suyas en un periodo que en el otro, y eso
        haría crecer o caer a los grupos sin que nada cambie:{" "}
        {outlets.join(", ")}.
      </p>
    </details>
  );
}

function listTitle({ fresh, active }: GroupTrends): string {
  const rising = active.filter(isRising).length;
  const names = plural(fresh.length, "nombre nuevo", "nombres nuevos");
  const growing = plural(rising, "grupo que sube", "grupos que suben");
  if (fresh.length && rising) return `${names} y ${growing}`;
  if (fresh.length) return `${names} en las noticias`;
  if (rising) return `${growing} en las noticias`;
  return active.length
    ? "Ningún grupo nuevo ni en claro aumento"
    : "Ningún grupo con dos casos";
}
