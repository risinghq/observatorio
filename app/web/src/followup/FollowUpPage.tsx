import { useContext } from "react";

import { useApi, type FollowUp, type Victim } from "../api.ts";
import { formatCount, plural } from "../format.ts";
import { DayKey } from "../parts/DayLine.tsx";
import { Heading, Method, Source } from "../parts/Heading.tsx";
import { GoContext, queryString, type Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import css from "./FollowUpPage.module.css";
import { Roster, VictimList } from "./Roster.tsx";

type Kind = "todas" | "transporte" | "comercio" | "otras";

const KINDS: { value: Kind; name: string }[] = [
  { value: "todas", name: "Todas" },
  { value: "transporte", name: "Transporte" },
  { value: "comercio", name: "Comercio" },
  { value: "otras", name: "Otras" },
];

/** Whom to call or visit: the victims of the last month and their days of care. */
export function FollowUpPage({ query }: { query: Query }) {
  const go = useContext(GoContext);
  const { place = "", tipo } = query;
  const { data, error } = useApi<FollowUp>(
    `/follow-up${queryString({ place })}`,
  );
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const kind = KINDS.find(({ value }) => value === tipo)?.value ?? "todas";
  const ofKind = (asked: Kind) =>
    data.victims.filter((v) => asked === "todas" || kindOf(v) === asked);
  const shown = Object.groupBy(ofKind(kind), ({ care }) => care.state);
  const now = data.victims.filter(({ care }) => care.state === "ahora").length;

  return (
    <div className={css.page}>
      <Heading title={careTitle(now)}>
        <p>
          Atacadas o amenazadas en los últimos 30 días. Entre el quinto y el
          decimocuarto día después de un ataque es cuando más vuelven a atacar a
          una empresa de transporte: son los días para llamar o visitar.
        </p>
        <Method>
          <p>
            Después de un ataque, de cada 100 empresas de transporte, entre 16 y
            17 fueron atacadas otra vez a ese ritmo mensual en los días 5 a 14,
            contra 6 en un periodo normal. Se midió con las noticias desde 2025
            y solo con transporte. En los demás negocios los días son una guía.
          </p>
          <p>
            Van primero las que ya habían sido atacadas antes y las que
            recibieron una nota escrita: volvieron a ser atacadas en 60 días el
            26 %, contra el 6 % del resto. No es la probabilidad de cada una.
          </p>
          <p>
            Solo aparecen víctimas que salieron en las noticias. Se nombra a las
            empresas de transporte, nunca a personas ni a negocios pequeños.
          </p>
        </Method>
      </Heading>

      <div className={css.tools}>
        <Segmented
          label="Tipo de víctima"
          options={KINDS.map(({ value, name }) => ({
            value,
            label: `${name} ${formatCount(ofKind(value).length)}`,
          }))}
          value={kind}
          onPick={(value) =>
            go({
              page: "seguimiento",
              query: { place, tipo: value === "todas" ? "" : value },
            })
          }
        />
        <DayKey />
        <Source of="prensa" />
      </div>

      {ofKind(kind).length === 0 ? (
        <p className="empty">
          Las noticias no cuentan ninguna víctima así aquí en los últimos 30
          días. Prueba con un lugar más grande.
        </p>
      ) : (
        <Roster today={data.today}>
          <VictimList
            title="Cuidar ahora"
            victims={shown.ahora ?? []}
            today={data.today}
          />
          <VictimList
            title="Empiezan pronto"
            victims={shown.pronto ?? []}
            today={data.today}
          />
          {shown.despues && (
            <details className={css.past}>
              <summary>
                Ya pasaron sus días de más cuidado:{" "}
                {formatCount(shown.despues.length)}
              </summary>
              <VictimList victims={shown.despues} today={data.today} />
            </details>
          )}
        </Roster>
      )}
    </div>
  );
}

const kindOf = ({ target }: Victim): Kind =>
  target === "transporte" || target === "comercio" ? target : "otras";

/** The finding a page about victims opens with. */
export const careTitle = (now: number): string =>
  now === 0
    ? "Ninguna víctima está hoy en sus días de más cuidado"
    : `${plural(now, "víctima necesita", "víctimas necesitan")} cuidado hoy`;
