import { useApi, type Act } from "../api.ts";
import { Link } from "../Link.tsx";
import { ActRow } from "./ActRow.tsx";

/** One act at its own address, for a report or a chat. */
export function ActPage({ id }: { id: number }) {
  const { data, error } = useApi<{ act: Act }>(`/acts/${id}`);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="empty">Cargando…</p>;
  const { act } = data;
  return (
    <div className="narrow">
      <h1>Hecho</h1>
      <ActRow key={act.id} act={act} open heading="h2" />
      {act.ubigeo && (
        <p className="after-act">
          <Link
            to={{
              page: "hechos",
              query: { crime: act.crime, place: act.ubigeo.slice(0, 4) },
            }}
          >
            Otros hechos del mismo delito en la zona
          </Link>
        </p>
      )}
    </div>
  );
}
