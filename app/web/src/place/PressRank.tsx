import { useApi, type Next } from "../api.ts";
import { crimeName, plural } from "../format.ts";
import { Method, Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { queryString } from "../router.ts";
import { DistrictRank } from "./DistrictRank.tsx";

/** The districts of a place with most cases in the news. */
export function PressRank({ place }: { place: string }) {
  const { data, error } = useApi<Next>(`/acts/next${queryString({ place })}`);

  return (
    <Part
      title="Distritos con más casos en 6 meses"
      aside={<Source of="prensa" />}
    >
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : !data ? (
        <p className="empty">Cargando…</p>
      ) : data.places.length === 0 ? (
        <p>Ninguna noticia de los últimos 6 meses da el distrito de un caso.</p>
      ) : (
        <DistrictRank
          place={place}
          ver=""
          districts={data.places.map(({ ubigeo, acts, recent, crime }) => ({
            ubigeo,
            count: acts,
            about: `${recent || "Ninguno"} en los últimos 30 días${
              crime ? `. Sobre todo ${crimeName(crime.name).toLowerCase()}` : ""
            }`,
          }))}
        />
      )}
      {data && <PressMethod next={data} />}
    </Part>
  );
}

function PressMethod({ next: { check, districts, unplaced } }: { next: Next }) {
  const of100 = (part: number, whole: number) =>
    Math.round((100 * part) / whole);
  return (
    <Method>
      <p>
        Cuenta los casos de los últimos 6 meses según la prensa. Donde la prensa
        cuenta poco, el mapa sale claro aunque haya violencia.
      </p>
      <p>
        {check
          ? `En los últimos tres meses, una lista hecha así acertó el distrito de ${of100(check.found, check.acts)} de cada 100 casos del mes siguiente. Al azar serían ${of100(check.named, districts) || "menos de 1"}.`
          : "Hay pocos casos para saber cuánto acierta esta lista: tómala solo como un resumen."}
      </p>
      {unplaced > 0 && (
        <p>
          {plural(unplaced, "caso no cuenta", "casos no cuentan")} aquí: la
          noticia no dice el distrito.
        </p>
      )}
    </Method>
  );
}
