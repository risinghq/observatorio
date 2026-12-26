import { useContext, useRef, useState } from "react";

import {
  useApi,
  type BriefAct,
  type GroupInfo,
  type Status,
  type Summary,
} from "../api.ts";
import { rememberedArea } from "../area.ts";
import { DeskContext } from "../desk/desk.ts";
import { changesOf, comparable } from "../explore/changes.ts";
import { plainTitle, titleParts } from "../explore/title.ts";
import {
  actTitle,
  formatCount,
  formatDay,
  formatWhen,
  plural,
} from "../format.ts";
import { Link } from "../Link.tsx";
import { dayAgo, periodRange, rangeName } from "../period.ts";
import { placeName, PlacesContext } from "../places.ts";
import { GoContext, queryString, type Query } from "../router.ts";
import css from "./Brief.module.css";
import { copyArticle } from "./copy.ts";
import { keyFacts } from "./keyFacts.ts";
import { Sources } from "./Sources.tsx";

/**
 * Half a page for whoever decides: the acts the user chose, or how much, what
 * changed and the main acts of a search. Every act has its sources.
 */
export function Brief({ query }: { query: Query }) {
  const places = useContext(PlacesContext);
  const go = useContext(GoContext);
  const { picks, togglePick, clearPicks } = useContext(DeskContext);
  const article = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState("");
  const { sin = "", ...filters } = query;
  const { hechos } = filters;
  const { data: summary, error } = useApi<Summary>(
    hechos ? null : `/acts/summary${queryString(filters)}`,
  );
  const told = useApi<{ acts: BriefAct[] }>(`/acts/brief${queryString(query)}`);
  const { data: info } = useApi<GroupInfo>(
    Number(filters.group) ? `/groups/${filters.group}` : null,
  );
  const { data: status } = useApi<Status>("/status");
  const failed = error ?? told.error;
  if (failed)
    return (
      <p className="error" role="alert">
        {failed}
      </p>
    );
  if ((!summary && !hechos) || !told.data)
    return <p className="empty">Cargando…</p>;

  const { acts } = told.data;
  const title = hechos
    ? plural(acts.length, "caso elegido", "casos elegidos")
    : titleParts(filters, info, summary, places)
        .map((p) => p.text)
        .join(", ") || plainTitle(filters);
  const { from, to } = periodRange(filters);
  const lastDay = filters.days ? dayAgo(0) : to;
  const before = summary?.before;
  const changes =
    before && comparable(before)
      ? changesOf(summary, before, filters, places)
      : [];
  const sources = acts.flatMap((a) => a.sources);
  const address = `${location.origin}/informe${queryString(query)}`;
  const leaveOut = (ids: string) =>
    go({ page: "informe", query: { ...filters, sin: ids } });
  const remove = (act: number) => {
    if (!hechos) return leaveOut([sin, act].filter(Boolean).join());
    if (picks.includes(act)) togglePick(act);
    const left = acts.map((a) => a.id).filter((id) => id !== act);
    go(
      left.length
        ? { page: "informe", query: { hechos: left.join() } }
        : { page: "hoy", query: { place: rememberedArea() } },
    );
  };

  return (
    <div className={css.page}>
      <div className={css.actions}>
        {hechos ? (
          <Link to={{ page: "hoy", query: { place: rememberedArea() } }}>
            Volver a Hoy
          </Link>
        ) : (
          <Link to={{ page: "explorar", query: filters }}>
            Volver a los casos
          </Link>
        )}
        <button
          type="button"
          className="primary"
          onClick={async () => setCopied(await copyArticle(article.current!))}
        >
          Copiar
        </button>
        <button type="button" onClick={() => window.print()}>
          Imprimir
        </button>
        {sin && (
          <button type="button" className="link" onClick={() => leaveOut("")}>
            Volver a poner los hechos quitados
          </button>
        )}
        {hechos && picks.length > 0 && (
          <button
            type="button"
            className="link"
            onClick={() => {
              clearPicks();
              go({ page: "hoy", query: { place: rememberedArea() } });
            }}
          >
            Empezar otro informe
          </button>
        )}
        <output>{copied}</output>
      </div>
      <article ref={article} className={css.brief}>
        <h1>{title}</h1>
        <p className={css.period}>
          {hechos
            ? `Preparado el ${formatDay(dayAgo(0))}`
            : from || to
              ? rangeName({ from, to: lastDay })
              : `Desde enero de 2025${status?.latest ? ` hasta el ${formatDay(status.latest)}` : ""}`}
        </p>
        {summary && <p>{keyFacts(summary, filters, places)}</p>}
        {changes.length > 0 && before && (
          <>
            <h2>Qué cambió</h2>
            <p>
              Frente a los días anteriores ({formatDay(before.from)} al{" "}
              {formatDay(before.to)}), con el mismo tiempo de noticias. Son
              hechos en la prensa: que bajen no prueba que haya menos delitos.
            </p>
            <ul>
              {changes.map((c) => (
                <li key={JSON.stringify(c.filter)}>
                  {c.label} {c.now > c.before ? "subió" : "bajó"} de{" "}
                  {formatCount(c.before)} a {formatCount(c.now)}.
                </li>
              ))}
            </ul>
          </>
        )}
        {acts.length > 0 && (
          <>
            {!hechos && <h2>Hechos más graves</h2>}
            <ul>
              {acts.map((a) => (
                <li key={a.id}>
                  <b>
                    {actTitle(a)}.{" "}
                    {a.ubigeo
                      ? placeName(places, a.ubigeo, filters.place)
                      : "Lugar no indicado"}
                    , {formatWhen(a)}
                    {!a.dated && " (fecha de publicación)"}.
                  </b>{" "}
                  {a.summary}{" "}
                  {a.sources.map((s) => `[${sources.indexOf(s) + 1}]`).join("")}{" "}
                  <button
                    type="button"
                    className="link"
                    aria-label={`Quitar del informe: ${a.summary}`}
                    onClick={() => remove(a.id)}
                  >
                    Quitar
                  </button>
                </li>
              ))}
            </ul>
            <h2>Fuentes</h2>
            <Sources sources={sources} />
          </>
        )}
        <p className={css.limits}>
          Hecho con noticias, no con denuncias. Lo que dice una noticia no
          prueba la responsabilidad de nadie.
          {!hechos &&
            status &&
            status.waiting > 0 &&
            ` Faltan analizar ${formatCount(status.waiting)} noticias, así que puede haber más hechos.`}{" "}
          Con los enlaces a cada noticia: <a href={address}>{address}</a>
        </p>
      </article>
    </div>
  );
}
