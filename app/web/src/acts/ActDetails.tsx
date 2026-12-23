import { useContext, useState } from "react";

import { peopleText } from "../../../src/news/labels.ts";
import { hasRole, useApi, type Act, type ActSources } from "../api.ts";
import { MeContext } from "../auth/me.ts";
import { request } from "../auth/session.ts";
import { formatDay, stateName, targetName } from "../format.ts";
import css from "./ActDetails.module.css";
import { Separated } from "./Separated.tsx";
import { SimilarActs } from "./SimilarActs.tsx";
import { SourceList } from "./SourceList.tsx";
import { Timeline } from "./Timeline.tsx";

/** What a date without its day means, by `dated`. */
const DATE_NOTES: Record<number, string> = {
  0: "La noticia no dice el día: es la fecha de publicación",
  2: "Las noticias solo dicen el mes",
  3: "Las noticias solo dicen el año",
  4: "Las noticias no dicen cuándo ocurrió, solo lo que pasó después",
};

/**
 * How the act went, the stories that say so, and the cases like it. An analyst
 * corrects here which stories tell one case.
 */
export function ActDetails({ act }: { act: Act }) {
  const me = useContext(MeContext);
  const { data, error, reload } = useApi<ActSources>(`/acts/${act.id}`);
  const [failed, setFailed] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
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

  // A correction changes the facts, and the list this came from stays old.
  const now = data?.act ?? act;
  const facts = [
    ["Lugar", now.spot],
    ["Víctima", now.target && targetName(now.target)],
    ["Personas", peopleText(now.people)],
    ["Modalidad", now.method],
    ["Fecha", DATE_NOTES[now.dated]],
    ["Estado", data && stateText(data)],
  ].filter(([, value]) => value);
  const onTakeOut =
    corrects && data && data.sources.length > 1 ? takeOut : undefined;
  return (
    <div className={css.details}>
      {facts.length > 0 && (
        <dl className={css.facts}>
          {facts.map(([name, value]) => (
            <div key={name as string}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Cargando noticias…</p>}
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
      {data && (
        <>
          <Separated
            acts={data.separated}
            onJoin={corrects ? join : undefined}
          />
          {joined && <output>Los dos casos ya son uno.</output>}
          {data.steps.length > 1 ? (
            <Timeline
              steps={data.steps}
              sources={data.sources}
              onTakeOut={onTakeOut}
            />
          ) : (
            <SourceList sources={data.sources} onTakeOut={onTakeOut} />
          )}
          {/* The key asks again once the case has other stories. */}
          <SimilarActs
            key={data.sources.length}
            act={now}
            onJoin={corrects ? join : undefined}
          />
        </>
      )}
    </div>
  );
}

/** How far the case got, and how fresh that is. */
const stateText = ({ act, sources }: ActSources): string => {
  const last = sources.map((s) => s.published).sort();
  return `${stateName(act.outcome)}. Última noticia: ${formatDay(last.at(-1)!)}`;
};
