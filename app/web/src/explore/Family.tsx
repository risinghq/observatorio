import type { GroupInfo } from "../api.ts";
import type { Query } from "../router.ts";
import css from "./Family.module.css";

const SHOWN = 6;

/** The groups that share a name with the chosen one, each a click away. */
export function Family({
  info: { members, heads },
  query,
  change,
}: {
  info: GroupInfo;
  query: Query;
  change: (values: Query) => void;
}) {
  if (!members.length && !heads.length) return null;
  const names = (groups: GroupInfo["members"]) =>
    groups.slice(0, SHOWN).map((g, at) => (
      <span key={g.id}>
        {at > 0 && ", "}
        <button
          type="button"
          className="link"
          onClick={() => change({ group: String(g.id) })}
        >
          {g.name}
        </button>
      </span>
    ));
  return (
    <div className={css.family}>
      {heads.length > 0 && <p>Lleva el nombre de {names(heads)}.</p>}
      {members.length > 0 && (
        <p>
          Llevan su nombre: {names(members)}
          {members.length > SHOWN && ` y ${members.length - SHOWN} más`}.{" "}
          {!query.family && (
            <button
              type="button"
              className="link"
              onClick={() => change({ family: "1" })}
            >
              Ver también sus hechos
            </button>
          )}
        </p>
      )}
      <p>Compartir el nombre no prueba que sean la misma organización.</p>
    </div>
  );
}
