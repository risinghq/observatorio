import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { apiGet, hasRole, typeName, type Me } from "../api.ts";
import {
  formatCount,
  monthName,
  nationalByMonth,
  type Counts,
  type SeriesIndex,
} from "../map/data.ts";
import { getSeries, Missing } from "../map/series.ts";
import { PlaceLink } from "../PlaceLink.tsx";
import type { Go } from "../router.ts";

type View = {
  domain: string;
  code: string;
  name: string;
  description: string;
  series: string | null;
  /** The domain's stories published this month. */
  month: number;
};

type Summary = {
  view: View;
  figures: {
    stories: number;
    storiesThisMonth: number;
    pending: number;
    nodes: number;
    edges: number;
    reviewedEdges: number;
  };
  storiesByWeek: { week: string; count: number }[];
  factsByType: { type: string; count: number }[];
  actors: {
    id: number;
    name: string;
    type: string;
    degree: number;
    reviewed: number;
  }[];
  recent: {
    id: number;
    ref: string;
    outlet: string;
    published: string | null;
    title: string;
    reviewed: boolean;
  }[];
};

type Bar = { label: string; value: number };

/** The national series of a view's modality: its last months, oldest first. */
export type Series = { modality: string; months: string[]; values: number[] };

const WEEKS = 12;
const MONTHS = 12;
const LAST_VIEW = "observatorio.vista";

function viewKey(v: { domain: string; code: string }) {
  return `${v.domain}/${v.code}`;
}

/** The view the URL names, else the one last opened on this device, else the first. */
function pickView(views: View[], domain?: string, code?: string): View {
  const wanted =
    domain && code ? `${domain}/${code}` : localStorage.getItem(LAST_VIEW);
  return views.find((v) => viewKey(v) === wanted) ?? views[0]!;
}

function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

const MONTH_LONG = new Intl.DateTimeFormat("es-PE", {
  month: "long",
  timeZone: "UTC",
});

/** "2026-10" as "octubre"; some ICU builds capitalise es-PE month names. */
function longMonth(month: string): string {
  return MONTH_LONG.format(new Date(`${month}-01T00:00:00Z`)).toLowerCase();
}

/** The month and year in Peru, as "Noviembre 2026". */
function currentMonth(now: Date): string {
  const parts = new Intl.DateTimeFormat("es-PE", {
    month: "long",
    year: "numeric",
    timeZone: "America/Lima",
  }).formatToParts(now);
  const month = parts.find((p) => p.type === "month")!.value;
  const year = parts.find((p) => p.type === "year")!.value;
  return `${month[0]!.toUpperCase()}${month.slice(1)} ${year}`;
}

/** The change from the month before to the last month, in whole percent. */
function lastChange(series: Series): number | null {
  const last = series.values.at(-1);
  const prev = series.values.at(-2);
  if (last === undefined || !prev) return null;
  return Math.round(((last - prev) / prev) * 100);
}

function signed(n: number): string {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCount(Math.abs(n))} %`;
}

/** The two sentences that open a view: the month's figure, then its top actor. */
export function viewAnswer(
  summary: Summary,
  series: Series | null,
  now: Date,
): string {
  let first: string;
  const last = series?.values.at(-1);
  if (series && last !== undefined) {
    const change = lastChange(series);
    const versus =
      change === null
        ? ""
        : `, ${signed(change)} frente a ${longMonth(series.months.at(-2)!)}`;
    first = `${plural(last, "denuncia", "denuncias")} de ${series.modality.toLowerCase()} en ${longMonth(series.months.at(-1)!)}${versus}.`;
  } else {
    const month = currentMonth(now).split(" ")[0]!.toLowerCase();
    first = `${plural(summary.figures.storiesThisMonth, "nota recogida", "notas recogidas")} en ${month}.`;
  }
  const top = summary.actors[0];
  const second = top
    ? `${top.name} es el actor con más relaciones: ${formatCount(top.degree)}, ${formatCount(top.reviewed)} ${top.reviewed === 1 ? "revisada" : "revisadas"}.`
    : "Todavía no hay relaciones en esta área.";
  return `${first} ${second}`;
}

export function VistasPage({
  me,
  go,
  domain,
  code,
}: {
  me: Me | null;
  go: Go;
  domain?: string;
  code?: string;
}) {
  const [views, setViews] = useState<View[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<{ views: View[] }>("/api/v1/views")
      .then((r) => setViews(r.views))
      .catch(() => setError("No se pudieron cargar las vistas."));
  }, []);

  const view = views && views.length > 0 ? pickView(views, domain, code) : null;
  useEffect(() => {
    if (view) localStorage.setItem(LAST_VIEW, viewKey(view));
  }, [view]);

  if (error) return <p className="error">{error}</p>;
  if (!views) return <p className="empty">Cargando vistas…</p>;
  if (!view) {
    return (
      <p className="empty">
        Todavía no hay vistas guardadas. Mientras tanto, la red muestra todo lo
        recogido.{" "}
        <PlaceLink to={{ page: "red" }} go={go}>
          Abrir la red
        </PlaceLink>
      </p>
    );
  }

  return (
    <div className="vistas">
      <nav className="rail" aria-labelledby="rail-title">
        <h2 id="rail-title" className="rail-title">
          Áreas
        </h2>
        {views.map((v) => (
          <PlaceLink
            key={viewKey(v)}
            to={{ page: "vistas", domain: v.domain, code: v.code }}
            go={go}
            className="rail-item"
            current={v === view}
          >
            <span className="rail-name">{v.name}</span>
            <span className="rail-meta">
              {plural(v.month, "nota nueva", "notas nuevas")} este mes
            </span>
          </PlaceLink>
        ))}
      </nav>
      <ViewSummary
        key={viewKey(view)}
        view={view}
        canReview={hasRole(me, "analyst")}
        go={go}
      />
    </div>
  );
}

const PRINTED = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** The modality's national counts for the last MONTHS months, or "missing". */
function useSeries(modality: string | null): Series | "missing" | null {
  const [series, setSeries] = useState<Series | "missing" | null>(null);
  useEffect(() => {
    if (!modality) return;
    getSeries<SeriesIndex>("sidpol.json")
      .then(async (index) => {
        const entry = index.modalities.find((m) => m.name === modality);
        if (!entry) throw new Missing(modality);
        const counts = await getSeries<Counts>(entry.file);
        const totals = nationalByMonth(counts, index.months.length);
        const from = Math.max(0, index.months.length - MONTHS);
        setSeries({
          modality,
          months: index.months.slice(from),
          values: totals.slice(from),
        });
      })
      .catch(() => setSeries("missing"));
  }, [modality]);
  return series;
}

function ViewSummary({
  view,
  canReview,
  go,
}: {
  view: View;
  canReview: boolean;
  go: Go;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [notes, setNotes] = useState("");
  const [printed, setPrinted] = useState<Date | null>(null);
  const [opened] = useState(() => new Date());
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const loaded = useSeries(view.series);
  const series = loaded === "missing" ? null : loaded;

  useEffect(() => {
    apiGet<Summary>(`/api/v1/views/${view.domain}/${view.code}`)
      .then((s) => {
        setPrinted(new Date());
        setSummary(s);
      })
      .catch(() => setError("No se pudo cargar el resumen de esta vista."));
  }, [view.domain, view.code]);

  // The cover's date is the day the report is printed, not the day the view
  // loaded: beforeprint fires before the browser lays the page out for print,
  // and flushSync lands it in the DOM inside that same turn.
  useEffect(() => {
    const mark = () => flushSync(() => setPrinted(new Date()));
    window.addEventListener("beforeprint", mark);
    return () => window.removeEventListener("beforeprint", mark);
  }, []);

  const print = () => {
    dialog.current?.close();
    window.print();
  };
  const now = printed ?? opened;

  return (
    <section className="vista">
      <div className="report-cover print-only">
        <p className="report-brand">Observatorio</p>
        <h1>{view.name}</h1>
        {view.description && (
          <p className="report-description">{view.description}</p>
        )}
        {printed && (
          <p className="report-date">Impreso el {PRINTED.format(printed)}</p>
        )}
        {notes.trim() !== "" && (
          <div className="report-summary">
            <h2>Resumen del analista</h2>
            <p>{notes}</p>
          </div>
        )}
      </div>
      <header className="vista-head">
        <div className="vista-title">
          <p className="eyebrow">{currentMonth(now)} · Vista del área</p>
          <h1>{view.name}</h1>
          {summary && (
            <p className="answer">{viewAnswer(summary, series, now)}</p>
          )}
        </div>
        <div className="vista-actions">
          <button
            type="button"
            className="primary"
            disabled={!summary}
            onClick={() => dialog.current?.showModal()}
          >
            Imprimir informe
          </button>
          <p className="vista-links">
            <PlaceLink to={{ page: "red", area: view.domain }} go={go}>
              Abrir la red del área
            </PlaceLink>
            {view.series && (
              <PlaceLink to={{ page: "mapa", modalidad: view.series }} go={go}>
                Ver en el mapa
              </PlaceLink>
            )}
          </p>
        </div>
      </header>

      <dialog
        ref={dialog}
        className="report-dialog"
        aria-labelledby="report-dialog-title"
      >
        <form
          method="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            print();
          }}
        >
          <h2 id="report-dialog-title">Imprimir informe</h2>
          <label htmlFor="vista-notes">Resumen del analista (opcional)</label>
          <p className="vista-report-hint" id="vista-notes-hint">
            Va en la portada del informe. No se guarda.
          </p>
          <textarea
            id="vista-notes"
            aria-describedby="vista-notes-hint"
            rows={6}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="dialog-actions">
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancelar
            </button>
            <button type="submit" className="primary">
              Imprimir
            </button>
          </div>
        </form>
      </dialog>

      {error && <p className="error">{error}</p>}
      {!error && !summary && <p className="empty">Cargando resumen…</p>}
      {summary && (
        <>
          <Figures figures={summary.figures} series={series} now={now} />
          <Provisional
            pending={summary.figures.pending}
            canReview={canReview}
            go={go}
          />
          <div className="vista-grid">
            {view.series && (
              <Monthly modality={view.series} series={loaded} go={go} />
            )}
            <Weekly
              bars={weekBars(summary.storiesByWeek, now)}
              wide={!view.series}
            />
            <Actors actors={summary.actors} go={go} />
            <Facts facts={summary.factsByType} />
            <Recent recent={summary.recent} />
          </div>
        </>
      )}
    </section>
  );
}

function Figures({
  figures,
  series,
  now,
}: {
  figures: Summary["figures"];
  series: Series | null;
  now: Date;
}) {
  const month = currentMonth(now).split(" ")[0]!.toLowerCase();
  const last = series?.values.at(-1);
  const change = series ? lastChange(series) : null;
  return (
    <div className="report-page">
      <h2 className="print-only">Cifras</h2>
      <dl className="figures">
        <div>
          <dt>Notas recogidas</dt>
          <dd>{formatCount(figures.stories)}</dd>
          <dd className="figure-note">
            {formatCount(figures.storiesThisMonth)} en {month}
          </dd>
        </div>
        <div>
          <dt>Actores y lugares</dt>
          <dd>{formatCount(figures.nodes)}</dd>
          <dd className="figure-note">en la red del área</dd>
        </div>
        <div>
          <dt>Relaciones revisadas</dt>
          <dd>{formatCount(figures.reviewedEdges)}</dd>
          <dd className="figure-note pending">
            de {formatCount(figures.edges)} propuestas
          </dd>
        </div>
        {series && last !== undefined && (
          <div>
            <dt>
              Denuncias de {series.modality.toLowerCase()},{" "}
              {longMonth(series.months.at(-1)!)}
            </dt>
            <dd>{formatCount(last)}</dd>
            <dd className="figure-note">
              {change !== null &&
                `${signed(change)} frente a ${longMonth(series.months.at(-2)!)} · `}
              SIDPOL
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/** How much is still unread, so a reader weighs the figures above. */
function Provisional({
  pending,
  canReview,
  go,
}: {
  pending: number;
  canReview: boolean;
  go: Go;
}) {
  if (pending === 0) return null;
  return (
    <p className="provisional">
      <strong>Provisional</strong>
      <span>
        {pending === 1
          ? "1 nota del área espera revisión"
          : `${formatCount(pending)} notas del área esperan revisión`}
        ; las cifras pueden cambiar.
      </span>
      {canReview && (
        <PlaceLink to={{ page: "revision" }} go={go}>
          Ir a Revisión
        </PlaceLink>
      )}
    </p>
  );
}

/** Monday of the given day, as YYYY-MM-DD in UTC (the API's week key). */
function monday(day: Date): Date {
  const d = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
  );
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
}

const SHORT = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** The last WEEKS weeks up to today's, with a zero for a week with no story. */
export function weekBars(rows: Summary["storiesByWeek"], today: Date): Bar[] {
  const counts = new Map(rows.map((r) => [r.week, r.count]));
  const start = monday(today);
  start.setUTCDate(start.getUTCDate() - 7 * (WEEKS - 1));
  const out: Bar[] = [];
  for (let i = 0; i < WEEKS; i++) {
    const key = start.toISOString().slice(0, 10);
    out.push({ label: SHORT.format(start), value: counts.get(key) ?? 0 });
    start.setUTCDate(start.getUTCDate() + 7);
  }
  return out;
}

function chartLabel(title: string, bars: Bar[]): string {
  return `${title}: ${bars.map((b) => `${b.label}, ${formatCount(b.value)}`).join("; ")}`;
}

function sum(bars: Bar[]): number {
  return bars.reduce((s, b) => s + b.value, 0);
}

function Monthly({
  modality,
  series,
  go,
}: {
  modality: string;
  series: Series | "missing" | null;
  go: Go;
}) {
  const title = `Denuncias de ${modality.toLowerCase()}, por mes`;
  if (series === null || series === "missing") {
    return (
      <section className="card span-2 report-page">
        <h2>{title}</h2>
        <p className="muted">
          {series === null
            ? "Cargando cifras…"
            : "Las cifras de la Policía todavía no están disponibles aquí."}
        </p>
      </section>
    );
  }
  const bars = series.months.map((m, i) => ({
    label: monthName(m).split(" ")[0]!,
    value: series.values[i]!,
  }));
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <figure className="card chart span-2 report-page">
      <div className="card-head">
        <h2>{title}</h2>
        <span className="card-sub">
          SIDPOL · {monthName(series.months[0]!)} –{" "}
          {monthName(series.months.at(-1)!)}
        </span>
      </div>
      <p className="visually-hidden">{chartLabel(title, bars)}</p>
      <div className="bars monthly" aria-hidden="true">
        {bars.map((b, i) => {
          const last = i === bars.length - 1;
          return (
            <div
              key={series.months[i]}
              className={last ? "bar-col last" : "bar-col"}
              title={`${b.label}: ${formatCount(b.value)}`}
            >
              {last && (
                <span className="bar-value">{formatCount(b.value)}</span>
              )}
              <div
                className="bar"
                style={{ height: `${Math.round((b.value / max) * 112)}px` }}
              />
            </div>
          );
        })}
      </div>
      <div className="bar-labels" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={series.months[i]}>{b.label}</span>
        ))}
      </div>
      <figcaption className="chart-foot">
        <span>
          Denuncias registradas por mes; una denuncia no es un delito
          comprobado. Fuente: SIDPOL, Policía Nacional del Perú. Total:{" "}
          {formatCount(sum(bars))}.
        </span>
        <PlaceLink
          to={{ page: "mapa", modalidad: modality }}
          go={go}
          className="chart-more"
        >
          Ver por departamento en el mapa
        </PlaceLink>
      </figcaption>
    </figure>
  );
}

function Weekly({ bars, wide }: { bars: Bar[]; wide: boolean }) {
  const title = "Notas por semana";
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <figure className={`card chart report-page${wide ? " span-2" : ""}`}>
      <div className="card-head">
        <h2>{title}</h2>
        <span className="card-sub">{WEEKS} semanas</span>
      </div>
      <p className="visually-hidden">{chartLabel(title, bars)}</p>
      <div className="bars weekly" aria-hidden="true">
        {bars.map((b, i) => (
          <div
            key={b.label}
            className={i === bars.length - 1 ? "bar current" : "bar"}
            style={{ height: `${Math.round((b.value / max) * 100)}%` }}
            title={`${b.label}: ${plural(b.value, "nota", "notas")}`}
          />
        ))}
      </div>
      <div className="axis" aria-hidden="true">
        <span>{bars[0]?.label}</span>
        <span>{bars.at(-1)?.label}</span>
      </div>
      <figcaption className="chart-note">
        Notas de prensa recogidas, por semana de publicación. Total:{" "}
        {formatCount(sum(bars))}. La última barra es la semana en curso.
      </figcaption>
    </figure>
  );
}

function Actors({ actors, go }: { actors: Summary["actors"]; go: Go }) {
  return (
    <section className="card report-page">
      <div className="card-head">
        <h2>Actores más conectados</h2>
        <span className="card-sub">relaciones</span>
      </div>
      {actors.length === 0 ? (
        <p className="muted">Todavía no hay relaciones en esta área.</p>
      ) : (
        <>
          <ol className="rows">
            {actors.map((a) => (
              <li key={a.id}>
                <PlaceLink
                  to={{ page: "red", node: a.id }}
                  go={go}
                  className="actor-row"
                >
                  <span className="actor-name">
                    <span className="name">{a.name}</span>
                    <span className="type">{typeName(a.type)}</span>
                  </span>
                  <ReviewedMeter reviewed={a.reviewed} total={a.degree} />
                  <span className="num">{formatCount(a.degree)}</span>
                </PlaceLink>
              </li>
            ))}
          </ol>
          <p className="legend" aria-hidden="true">
            <span className="swatch reviewed" />
            revisadas
            <span className="swatch unreviewed" />
            sin revisar
          </p>
        </>
      )}
    </section>
  );
}

/** A bar whose solid part is the share of relations a reviewer vouched for. */
export function ReviewedMeter({
  reviewed,
  total,
}: {
  reviewed: number;
  total: number;
}) {
  const pct = total > 0 ? Math.round((reviewed / total) * 100) : 0;
  return (
    <>
      <span className="meter" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="visually-hidden">
        {formatCount(reviewed)} de {formatCount(total)} revisadas
      </span>
    </>
  );
}

function Facts({ facts }: { facts: Summary["factsByType"] }) {
  const max = Math.max(1, ...facts.map((f) => f.count));
  return (
    <section className="card">
      <div className="card-head">
        <h2>Hechos por tipo</h2>
      </div>
      {facts.length === 0 ? (
        <p className="muted">Todavía no hay hechos en la red.</p>
      ) : (
        <ul className="facts">
          {facts.map((f) => (
            <li key={f.type}>
              <span>{typeName(f.type)}</span>
              <span className="num">{formatCount(f.count)}</span>
              <span className="fact-bar" aria-hidden="true">
                <span
                  style={{ width: `${Math.round((f.count / max) * 100)}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const DAY = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function ReviewChip({ reviewed }: { reviewed: boolean }) {
  return (
    <span className={reviewed ? "status reviewed" : "status unreviewed"}>
      {reviewed ? "Revisada" : "Sin revisar"}
    </span>
  );
}

function Recent({ recent }: { recent: Summary["recent"] }) {
  return (
    <section className="card report-page">
      <div className="card-head">
        <h2>Notas más recientes</h2>
        <span className="card-sub">prensa</span>
      </div>
      {recent.length === 0 ? (
        <p className="muted">Todavía no hay notas recogidas.</p>
      ) : (
        <ul className="rows">
          {recent.map((d) => (
            <li key={d.id} className="story">
              {/^https?:\/\//.test(d.ref) ? (
                <a href={d.ref} target="_blank" rel="noreferrer">
                  {d.title}
                </a>
              ) : (
                <span>{d.title}</span>
              )}
              <span className="story-meta">
                <span>
                  {d.outlet}
                  {d.published && ` · ${DAY.format(new Date(d.published))}`}
                </span>
                <ReviewChip reviewed={d.reviewed} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
