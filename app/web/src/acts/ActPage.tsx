import { useContext, useState } from "react";

import { hasRole, useApi, type Act, type ActSources } from "../api.ts";
import { MeContext } from "../auth/me.ts";
import { request } from "../auth/session.ts";
import { FollowButton } from "../desk/FollowButton.tsx";
import { PickButton } from "../desk/PickButton.tsx";
import {
  crimeName,
  formatDay,
  formatWhen,
  outcomeName,
  plural,
  stateName,
} from "../format.ts";
import { Link } from "../Link.tsx";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { placeName, PlacesContext } from "../places.ts";
import { Accused } from "./Accused.tsx";
import css from "./ActPage.module.css";
import { attackFacts, type Fact } from "./facts.ts";
import { Facts } from "./Facts.tsx";
import { History } from "./History.tsx";
import { Separated } from "./Separated.tsx";
import { SimilarActs } from "./SimilarActs.tsx";

/** Groups that fit beside the attack. More of them take the whole width. */
const BESIDE = 5;

/**
 * One case at its own address: what is known, how sure it is and what looks
 * like it. An analyst corrects here which stories tell one case.
 */
export function ActPage({ id }: { id: number }) {
  const places = useContext(PlacesContext);
  const me = useContext(MeContext);
  const { data, error, reload } = useApi<ActSources>(`/acts/${id}`);
  const [failed, setFailed] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p className="empty">Cargando…</p>;

  const { act, detail, steps, sources, separated } = data;
  const corrects = me && hasRole(me, "analyst");
  const post = (what: string, body: object, then: () => void) => {
    setFailed(null);
    request(`/acts/${act.id}/${what}`, "POST", body)
      .then(then)
      .catch((err: Error) => setFailed(err.message));
  };
  const takeOut = (incidents: number[]) =>
    post("take-out", { incidents }, reload);
  const join = (other: Act) =>
    post("join", { act: other.id }, () => {
      setJoined(true);
      reload();
    });

  const facts = attackFacts(act, detail);
  const where = act.ubigeo && placeName(places, act.ubigeo);
  const manyGroups = act.groups.length > BESIDE;
  return (
    <article className={css.page}>
      <div className={css.known}>
        <header className={css.head}>
          <h1>
            {crimeName(act.crime)}
            {where && ` en ${where}`}
          </h1>
          <p className={css.when}>
            {[
              formatWhen(act),
              act.outcome !== "otro" && outcomeName(act.outcome),
              !where && "Lugar no indicado",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className={css.summary}>{act.summary}</p>
          <div className={css.actions}>
            <FollowButton query={{ hechos: String(act.id) }} />
            <PickButton act={act} />
            {act.ubigeo && (
              <Link
                to={{
                  page: "casos",
                  query: { crime: act.crime, place: act.ubigeo.slice(0, 4) },
                }}
              >
                Otros casos del mismo delito en la zona
              </Link>
            )}
          </div>
          {failed && (
            <p className="error" role="alert">
              {failed}
            </p>
          )}
          {joined && <output>Los dos casos ya son uno.</output>}
          <Separated acts={separated} onJoin={corrects ? join : undefined} />
        </header>
        <Part title="Qué tan seguro es">
          <Facts facts={certainty(data)} />
        </Part>
        <div className={manyGroups ? css.across : css.attack}>
          <Part title="Víctimas y ataque">
            {facts.length ? (
              <Facts facts={facts} />
            ) : (
              <p>Las noticias no dan más detalles.</p>
            )}
          </Part>
        </div>
        <div className={manyGroups ? `${css.long} ${css.across}` : css.long}>
          <Part title="A quién acusa la prensa">
            <Accused groups={act.groups} sources={sources} />
          </Part>
        </div>
      </div>

      <div className={css.long}>
        <Part title="Qué se contó y cuándo" aside={<Source of="prensa" />}>
          <History
            steps={steps}
            sources={sources}
            onTakeOut={corrects && sources.length > 1 ? takeOut : undefined}
          />
        </Part>
      </div>

      {/* The key asks again once the case has other stories. */}
      <SimilarActs
        key={sources.length}
        act={act}
        onJoin={corrects ? join : undefined}
      />
    </article>
  );
}

/** What the date of the case rests on, by `dated`. */
const DATE_NOTES: Record<number, string> = {
  0: "Es la de publicación: la noticia no dice el día",
  1: "El día que dan las noticias",
  2: "Las noticias solo dicen el mes",
  3: "Las noticias solo dicen el año",
  4: "Las noticias no dicen cuándo ocurrió, solo lo que pasó después",
};

/** How many tell it, how they were put together and how fresh it is. */
function certainty({ act, sources }: ActSources): Fact[] {
  const outlets = new Set(sources.map((s) => s.outlet)).size;
  const told = `${plural(sources.length, "noticia", "noticias")} de ${plural(outlets, "medio", "medios")}`;
  const last = sources
    .map((s) => s.published)
    .sort()
    .at(-1);
  const doubts = sources.filter((s) => s.how === "modelo" && !s.sure).length;
  const facts: [string, string | false | undefined][] = [
    [
      "Lo cuentan",
      outlets === 1 ? `${told}. Conviene confirmarlo con otra fuente` : told,
    ],
    ["Fecha", DATE_NOTES[act.dated]],
    ["Estado", stateName(act.outcome)],
    ["Lo último", last && formatDay(last)],
    [
      "Dudas",
      doubts > 0 &&
        `La IA unió ${plural(doubts, "noticia", "noticias")} sin estar segura`,
    ],
  ];
  return facts.filter((fact): fact is Fact => !!fact[1]);
}
