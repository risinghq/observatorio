import { useContext } from "react";

import { useApi, type Act, type Shared } from "../api.ts";
import { actTitle, formatWhen, plural, targetName } from "../format.ts";
import { Link } from "../Link.tsx";
import { placeName, PlacesContext } from "../places.ts";
import css from "./SimilarActs.module.css";

/** Cases near this one in time and place that look like it, and why. */
export function SimilarActs({
  act,
  onJoin,
}: {
  act: Act;
  /** Says that one of them is this same case. Absent when the reader may not. */
  onJoin?: (other: Act) => void;
}) {
  const places = useContext(PlacesContext);
  const { data } = useApi<{ similar: { act: Act; shared: Shared[] }[] }>(
    `/acts/${act.id}/similar`,
  );
  if (!data?.similar.length) return null;
  return (
    <details className={css.similar}>
      <summary>
        {plural(data.similar.length, "caso parecido", "casos parecidos")}
      </summary>
      <p className="muted">
        Coinciden en delito, provincia y fechas cercanas. Eso no prueba que sean
        de los mismos autores.
      </p>
      <ul>
        {data.similar.map(({ act: other, shared }) => (
          <li key={other.id}>
            <Link to={{ page: "hechos", id: other.id }}>{actTitle(other)}</Link>
            <p className="muted">
              {other.ubigeo && `${placeName(places, other.ubigeo)}, `}
              {formatWhen(other)}
            </p>
            <p>{other.summary}</p>
            <p>
              <b>Coincide:</b>{" "}
              {shared.map((s) => sharedName(s, other)).join(", ")}
            </p>
            {onJoin && (
              <button
                type="button"
                className="link"
                onClick={() => onJoin(other)}
              >
                Es el mismo caso
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function sharedName(shared: Shared, { target }: Act): string {
  switch (shared) {
    case "grupo":
      return "mismo grupo";
    case "victima":
      return `mismo tipo de víctima (${targetName(target!).toLowerCase()})`;
    case "explosivos":
      return "uso de explosivos";
    case "sitio":
      return "mismo lugar";
    case "distrito":
      return "mismo distrito";
  }
}
