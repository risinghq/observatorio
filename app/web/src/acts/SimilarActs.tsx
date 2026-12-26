import { useContext } from "react";

import { useApi, type Act, type Shared } from "../api.ts";
import { actTitle, formatWhen, plural, targetName } from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { isAccused } from "./accusation.ts";
import css from "./SimilarActs.module.css";

/** Cases near this one that look like it, set out so they can be compared. */
export function SimilarActs({
  act,
  onJoin,
}: {
  act: Act;
  /** Says that one of them is this same case. Absent when the reader may not. */
  onJoin?: (other: Act) => void;
}) {
  const places = useContext(PlacesContext);
  const { data, error } = useApi<{ similar: { act: Act; shared: Shared[] }[] }>(
    `/acts/${act.id}/similar`,
  );
  return (
    <Part title="Casos parecidos" aside={<Source of="prensa" />}>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p className="muted">Buscando casos parecidos…</p>}
      {data?.similar.length === 0 && (
        <p className={css.note}>
          Ningún caso cercano en fecha y lugar se le parece.
        </p>
      )}
      {!!data?.similar.length && (
        <div className={css.similar}>
          <p className={css.note}>
            Mismo delito y provincia, en fechas cercanas. Eso no prueba que sean
            de los mismos autores.
          </p>
          <ul>
            {data.similar.map(({ act: other, shared }) => (
              <li key={other.id}>
                <p>
                  <b>{distance(act, other)}</b>
                  <span className={css.aside}>{formatWhen(other)}</span>
                </p>
                <p>
                  {other.ubigeo
                    ? placeName(places, other.ubigeo)
                    : "Lugar no indicado"}
                </p>
                <div>
                  <Link to={{ page: "hechos", id: other.id }}>
                    {actTitle(other)}
                  </Link>
                  <p>{other.summary}</p>
                </div>
                <p>
                  <span className={css.aside}>Coincide en</span>
                  {shared.map((s) => sharedName(s, other)).join(", ")}
                </p>
                <p>
                  <span className={css.aside}>La prensa acusa a</span>
                  {accusedText(other)}
                </p>
                {onJoin && (
                  <p className={css.join}>
                    <button type="button" onClick={() => onJoin(other)}>
                      Es el mismo caso
                    </button>
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Part>
  );
}

const DAY = 86_400_000;

/** "3 días después", when the press gives the day of both. */
function distance(act: Act, other: Act): string {
  if (act.dated !== 1 || other.dated !== 1) return "En fechas cercanas";
  const days = Math.round((dayStart(other) - dayStart(act)) / DAY);
  if (!days) return "El mismo día";
  return `${plural(Math.abs(days), "día", "días")} ${days > 0 ? "después" : "antes"}`;
}

const dayStart = ({ date }: Act): number => Date.parse(date.slice(0, 10));

const accusedText = ({ groups }: Act): string =>
  groups
    .filter(isAccused)
    .map((g) => g.name)
    .join(", ") || "Ningún grupo";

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
