import { formatCount } from "../format.ts";
import { monthName } from "../map/data.ts";
import { Method, Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { inPlace } from "../places.ts";
import { RECENT } from "../rising/rises.ts";
import type { Rising, useRising } from "../rising/useRising.ts";
import { DistrictRank } from "./DistrictRank.tsx";

/** Where extortion reports jumped, and where there are most. */
export function PoliceRank({
  place,
  police: { data, failed },
}: {
  place: string;
  police: ReturnType<typeof useRising>;
}) {
  if (failed)
    return (
      <p className="error" role="alert">
        No se pudieron cargar las denuncias. Recarga la página.
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const rising = data.rising.filter(({ ubigeo }) => inPlace(ubigeo, place));
  return (
    <>
      <Part title="Suben más de lo normal" aside={<Source of="policia" />}>
        {rising.length ? (
          <DistrictRank
            place={place}
            ver="denuncias"
            districts={rising.map(({ ubigeo, reports, expected, months }) => ({
              ubigeo,
              count: reports,
              about: `En vez de ${formatCount(Math.round(expected))}${months > 1 ? `. Lleva ${months} meses así` : ""}`,
            }))}
          />
        ) : (
          <p>Ningún distrito tiene una subida clara.</p>
        )}
        <RisingMethod rising={data} />
      </Part>
      <Part title="Con más denuncias" aside={<Source of="policia" />}>
        <DistrictRank
          place={place}
          ver="denuncias"
          districts={mostReports(data, place)}
        />
      </Part>
    </>
  );
}

function RisingMethod({ rising: { record, from, to } }: { rising: Rising }) {
  const of100 = (part: number, whole: number) =>
    Math.round((100 * part) / whole);
  return (
    <Method>
      <p>
        Distritos con muchas más denuncias que las esperadas, de{" "}
        {monthName(from)} a {monthName(to)}. Lo esperado sale de las denuncias
        del distrito en los 12 meses anteriores y del cambio en todo el país.
      </p>
      {record.alerts > 0 && record.others > 0 && (
        <p>
          En el último año medido, {of100(record.held, record.alerts)} de cada
          100 avisos seguían altos tres meses después. Entre los distritos sin
          aviso fueron {of100(record.othersHeld, record.others)} de cada 100.
        </p>
      )}
      <p>
        Una subida de denuncias puede venir de más extorsiones o de más gente
        que denuncia.
      </p>
    </Method>
  );
}

const mostReports = ({ rows }: Rising, place: string) =>
  Object.entries(rows)
    .filter(([ubigeo]) => inPlace(ubigeo, place))
    .map(([ubigeo, row]) => ({
      ubigeo,
      count: row.slice(-RECENT).reduce((a, b) => a + b, 0),
    }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
