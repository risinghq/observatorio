import { Fragment, useContext, useState } from "react";

import {
  hasRole,
  useApi,
  type Count,
  type Group,
  type Profile,
} from "../api.ts";
import { request, type User } from "../auth/session.ts";
import { ActRow } from "../acts/ActRow.tsx";
import { Bars, Months } from "../Bars.tsx";
import { crimeName, fold, formatDay, plural, targetName } from "../format.ts";
import { Link } from "../Link.tsx";
import { CountMap } from "../map/CountMap.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { GoContext } from "../router.ts";

const PAGE = 30;

/** One group: where, in what, how and with whom it acts. */
export function GroupPage({ id, me }: { id: number; me: User }) {
  const go = useContext(GoContext);
  const places = useContext(PlacesContext);
  const { data, error, reload } = useApi<Profile>(`/groups/${id}`);
  const [shown, setShown] = useState(PAGE);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="empty">Cargando…</p>;

  const { group, acts } = data;
  const isActor = (a: { role: string }) => a.role.endsWith("autor");
  const acted = acts.filter(isActor);
  const others = acts.length - acted.length;
  const ordered = [...acted, ...acts.filter((a) => !isActor(a))];
  const dates = acted.map((a) => a.date).sort();
  return (
    <>
      <h1>{group.name}</h1>
      <p className="lead">
        {acted.length > 0
          ? `La prensa le atribuye ${plural(acted.length, "hecho", "hechos")}${
              acted.length > 1
                ? `, del ${formatDay(dates[0]!)} al ${formatDay(dates.at(-1)!)}`
                : ""
            }.`
          : "La prensa no le atribuye ningún hecho."}
        {others > 0 &&
          ` En ${others === 1 ? "otro" : `otros ${others}`} aparece sin ser el autor.`}
      </p>
      {hasRole(me, "analyst") && (
        <Edit
          profile={data}
          onDone={(to) =>
            to === group.id ? reload() : go({ page: "grupos", id: to })
          }
        />
      )}
      <div className="split">
        <div className="split-side">
          {acted.length > 0 && (
            <>
              <section>
                <h2>Dónde actúa</h2>
                <CountMap
                  counts={data.places}
                  total={acted.length}
                  place={commonPlace(data.places)}
                  onPick={(place) =>
                    go({
                      page: "hechos",
                      query: {
                        group: String(group.id),
                        ...(place && { place }),
                      },
                    })
                  }
                />
                <Bars
                  counts={data.places.slice(0, 8)}
                  label={(code) => (
                    <Link
                      to={{
                        page: "hechos",
                        query: { group: String(group.id), place: code },
                      }}
                    >
                      {placeName(places, code)}
                    </Link>
                  )}
                />
              </section>
              <section>
                <h2>Delitos</h2>
                <Bars
                  counts={data.crimes}
                  label={(code) => (
                    <Link
                      to={{
                        page: "hechos",
                        query: { group: String(group.id), crime: code },
                      }}
                    >
                      {crimeName(code)}
                    </Link>
                  )}
                />
              </section>
              {data.targets.length > 0 && (
                <section>
                  <h2>A quién ataca</h2>
                  <Bars
                    counts={data.targets}
                    label={(code) => (
                      <Link
                        to={{
                          page: "hechos",
                          query: { group: String(group.id), target: code },
                        }}
                      >
                        {targetName(code)}
                      </Link>
                    )}
                  />
                </section>
              )}
            </>
          )}
          {data.related.length > 0 && (
            <section>
              <h2>Aparece junto a</h2>
              <ul className="related">
                {data.related.map((r) => (
                  <li key={r.id}>
                    <Link to={{ page: "grupos", id: r.id }}>{r.name}</Link>{" "}
                    <span className="muted">
                      {plural(r.acts, "hecho", "hechos")}
                      {r.rival > 0 && ", como rival"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <section aria-label="Hechos del grupo">
          <h2>
            {acted.length > 0 ? "Hechos que se le atribuyen" : "Dónde aparece"}
          </h2>
          {data.months.length > 1 && <Months counts={data.months} />}
          {ordered.slice(0, shown).map((a, i) => (
            <Fragment key={a.id}>
              {i > 0 && i === acted.length && (
                <h2 className="others">Otros hechos donde aparece</h2>
              )}
              <ActRow
                act={{
                  ...a,
                  groups: a.groups.filter((g) => g.id !== group.id),
                }}
                role={a.role}
              />
            </Fragment>
          ))}
          {acts.length > shown && (
            <button
              type="button"
              className="more"
              onClick={() => setShown(shown + PAGE)}
            >
              Mostrar más
            </button>
          )}
        </section>
      </div>
    </>
  );
}

/** The smallest province or department that holds every act, or "". */
function commonPlace(places: Count[]): string {
  const [first = ""] = places[0] ?? [];
  const digits = [4, 2].find((n) => {
    const place = first.slice(0, n);
    return place.length === n && places.every(([c]) => c.startsWith(place));
  });
  return first.slice(0, digits ?? 0);
}

/**
 * The press writes one group's name in several ways. An analyst says which are
 * the same, and which names are not a group at all; both can be undone.
 */
function Edit({
  profile: { group, spellings, similar },
  onDone,
}: {
  profile: Profile;
  onDone: (group: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [split, setSplit] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const patch = (id: number, body: object, then: (to: number) => void) => {
    setError(null);
    request<{ id?: number }>(`/groups/${id}`, "PATCH", body)
      .then((r) => then(r.id ?? id))
      .catch((err: Error) => setError(err.message));
  };
  return (
    <div className="edit">
      {spellings.length > 0 && (
        <p>
          También escrito{" "}
          {spellings.map((s) => (
            <span key={s.id} className="spelling">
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
            </span>
          ))}
        </p>
      )}
      {split && (
        <output>
          {split} volverá a tener sus propios hechos en la próxima
          actualización.
        </output>
      )}
      {group.hidden ? (
        <output className="warn">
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
        <div className="edit-actions">
          <button
            type="button"
            aria-expanded={joining}
            onClick={() => setJoining(!joining)}
          >
            Unir con otro grupo
          </button>
          <button
            type="button"
            onClick={() => patch(group.id, { hidden: true }, onDone)}
          >
            No es un grupo
          </button>
        </div>
      )}
      {joining && (
        <JoinTo
          group={group}
          similar={similar}
          onPick={(to) =>
            patch(group.id, { joined_to: to }, (id) => {
              setJoining(false);
              onDone(id);
            })
          }
        />
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function JoinTo({
  group,
  similar,
  onPick,
}: {
  group: Profile["group"];
  similar: number[];
  onPick: (to: number) => void;
}) {
  const { data } = useApi<{ groups: Group[] }>("/groups");
  const [name, setName] = useState("");
  const suggested = !name.trim() && similar.length > 0;
  const found = data?.groups.filter((g) =>
    suggested
      ? similar.includes(g.id)
      : g.id !== group.id && fold(g.name).includes(fold(name)),
  );
  return (
    <div className="join">
      <label>
        ¿Con cuál? Sus hechos quedarán bajo ese nombre
        <input
          type="search"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {suggested && <p className="muted">Nombres parecidos</p>}
      <ul>
        {found?.slice(0, 8).map((g) => (
          <li key={g.id}>
            <button type="button" onClick={() => onPick(g.id)}>
              {g.name}{" "}
              <span className="muted">{plural(g.acts, "hecho", "hechos")}</span>
            </button>
          </li>
        ))}
      </ul>
      {found?.length === 0 && (
        <p className="muted">Ningún grupo tiene ese nombre.</p>
      )}
    </div>
  );
}
