import { useState } from "react";

import { useApi, type Group, type GroupInfo } from "../api.ts";
import { request } from "../auth/session.ts";
import { fold, plural } from "../format.ts";
import css from "./GroupEdit.module.css";

/**
 * The press writes one group's name in several ways. An analyst says which are
 * the same, and which names are not a group at all; both can be undone.
 */
export function GroupEdit({
  info: { group, spellings, similar },
  onDone,
}: {
  info: GroupInfo;
  /** Gets the group that now holds the acts. */
  onDone: (group: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [split, setSplit] = useState<string | null>(null);
  const patch = (id: number, body: object, then: (to: number) => void) => {
    setError(null);
    request<{ id?: number }>(`/groups/${id}`, "PATCH", body)
      .then((r) => then(r.id ?? id))
      .catch((err: Error) => setError(err.message));
  };
  return (
    <section className={css.edit} aria-label={`Corregir ${group.name}`}>
      {spellings.length > 0 && (
        <ul className={css.spellings}>
          {spellings.map((s) => (
            <li key={s.id}>
              {s.name}{" "}
              <button
                type="button"
                className="link"
                aria-label={`Separar ${s.name}`}
                onClick={() =>
                  patch(s.id, { joined_to: null }, () => {
                    setSplit(s.name);
                    onDone(group.id);
                  })
                }
              >
                Separar
              </button>
            </li>
          ))}
        </ul>
      )}
      {split && (
        <output>
          {split} volverá a tener sus propios hechos en la próxima
          actualización.
        </output>
      )}
      <JoinTo
        group={group}
        similar={similar}
        onPick={(to) => patch(group.id, { joined_to: to }, onDone)}
      />
      {group.hidden ? (
        <output className={css.hidden}>
          No aparece en la lista porque alguien indicó que no es un grupo.{" "}
          <button
            type="button"
            className="link"
            onClick={() => patch(group.id, { hidden: false }, onDone)}
          >
            Volver a mostrar
          </button>
        </output>
      ) : (
        <button
          type="button"
          onClick={() => patch(group.id, { hidden: true }, onDone)}
        >
          No es un grupo
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function JoinTo({
  group,
  similar,
  onPick,
}: {
  group: GroupInfo["group"];
  similar: number[];
  onPick: (to: number) => void;
}) {
  const { data } = useApi<{ groups: Group[] }>("/groups");
  const [name, setName] = useState("");
  const typed = fold(name.trim());
  const found = data?.groups.filter((g) =>
    typed
      ? g.id !== group.id && fold(g.name).includes(typed)
      : similar.includes(g.id),
  );
  return (
    <div className={css.join}>
      <label>
        Es el mismo grupo que
        <input
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="Nombre del otro grupo"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {!typed && similar.length > 0 && (
        <p className="muted">Nombres parecidos</p>
      )}
      <ul>
        {found?.slice(0, 8).map((g) => (
          <li key={g.id}>
            <button
              type="button"
              className={css.option}
              onClick={() => onPick(g.id)}
            >
              Unir con {g.name}{" "}
              <span className="muted">
                {plural(g.acts + g.mentions, "hecho", "hechos")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {typed && found?.length === 0 && (
        <p className="muted">Ningún grupo tiene ese nombre.</p>
      )}
    </div>
  );
}
