import { useEffect, useRef, useState, type ReactNode } from "react";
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
};

type Summary = {
  view: View;
  figures: { stories: number; pending: number; nodes: number; edges: number };
  storiesByWeek: { week: string; count: number }[];
  factsByType: { type: string; count: number }[];
  actors: { id: number; name: string; type: string; degree: number }[];
  recent: {
    id: number;
    ref: string;
    outlet: string;
    published: string | null;
    title: string;
  }[];
};

type Bar = { label: string; value: number };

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
    <div className="page">
      {views.length > 1 && (
        <nav className="tabs" aria-label="Vistas guardadas">
          {views.map((v) => (
            <PlaceLink
              key={viewKey(v)}
              to={{ page: "vistas", domain: v.domain, code: v.code }}
              go={go}
              className={v === view ? "tab active" : "tab"}
            >
              <span aria-current={v === view ? "page" : undefined}>
                {v.name}
              </span>
            </PlaceLink>
          ))}
        </nav>
      )}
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
  const [weeks, setWeeks] = useState<Bar[]>([]);
  const [notes, setNotes] = useState("");
  const [printed, setPrinted] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    apiGet<Summary>(`/api/v1/views/${view.domain}/${view.code}`)
      .then((s) => {
        setPrinted(new Date());
        setSummary(s);
        setWeeks(weekBars(s.storiesByWeek, new Date()));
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
        <div>
          <h1>{view.name}</h1>
          {view.description && (
            <p className="vista-description">{view.description}</p>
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
          <Figures figures={summary.figures} />
          <Backlog
            pending={summary.figures.pending}
            canReview={canReview}
            go={go}
          />
          <div className="vista-grid">
            <Actors actors={summary.actors} go={go} />
            <Chart
              title="Notas por semana"
              caption="Notas recogidas de la prensa, por semana de publicación."
              bars={weeks}
              className="report-page"
            />
            {view.series && <OfficialSeries modality={view.series} go={go} />}
            <Facts facts={summary.factsByType} />
            <Recent recent={summary.recent} />
          </div>
          <p className="vista-more">
            <PlaceLink to={{ page: "red", area: view.domain }} go={go}>
              Buscar en la red de esta área
            </PlaceLink>
          </p>
        </>
      )}
    </section>
  );
}

function Figures({ figures }: { figures: Summary["figures"] }) {
  return (
    <div className="report-page">
      <h2 className="print-only">Cifras</h2>
      <dl className="vista-figures">
        <div>
          <dt>Notas recogidas</dt>
          <dd>{formatCount(figures.stories)}</dd>
        </div>
        <div>
          <dt>Actores y lugares</dt>
          <dd>{formatCount(figures.nodes)}</dd>
        </div>
        <div>
          <dt>Relaciones revisadas</dt>
          <dd>{formatCount(figures.edges)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** How much is still unread, so a reader weighs the figures above. */
function Backlog({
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
    <p className="vista-backlog">
      {pending === 1
        ? "1 nota espera revisión"
        : `${formatCount(pending)} notas esperan revisión`}
      ; las cifras pueden cambiar.
      {canReview && (
        <button
          type="button"
          className="link"
          onClick={() => go({ page: "revision" })}
        >
          Revisar
        </button>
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

function OfficialSeries({ modality, go }: { modality: string; go: Go }) {
  const [bars, setBars] = useState<Bar[] | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    getSeries<SeriesIndex>("sidpol.json")
      .then(async (index) => {
        const entry = index.modalities.find((m) => m.name === modality);
        if (!entry) throw new Missing(modality);
        const counts = await getSeries<Counts>(entry.file);
        const totals = nationalByMonth(counts, index.months.length);
        const from = Math.max(0, index.months.length - MONTHS);
        setBars(
          index.months.slice(from).map((m, i) => ({
            label: monthName(m),
            value: totals[from + i]!,
          })),
        );
      })
      .catch(() => setMissing(true));
  }, [modality]);

  const title = `Denuncias de ${modality.toLowerCase()} en el Perú`;
  if (missing) {
    return (
      <section className="vista-card report-page">
        <h2>{title}</h2>
        <p className="muted">
          Las cifras de la Policía todavía no están disponibles aquí.
        </p>
      </section>
    );
  }
  if (!bars) {
    return (
      <section className="vista-card report-page">
        <h2>{title}</h2>
        <p className="muted">Cargando cifras…</p>
      </section>
    );
  }
  return (
    <Chart
      title={title}
      caption="Denuncias registradas por mes; una denuncia no es un delito comprobado. Fuente: SIDPOL, Policía Nacional del Perú."
      bars={bars}
      className="report-page"
      more={
        <PlaceLink to={{ page: "mapa", modalidad: modality }} go={go}>
          Ver por departamento en el mapa
        </PlaceLink>
      }
    />
  );
}

function Chart({
  title,
  caption,
  bars,
  className,
  more,
}: {
  title: string;
  caption: string;
  bars: Bar[];
  className?: string;
  more?: ReactNode;
}) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const total = bars.reduce((s, b) => s + b.value, 0);
  const width = 100 / bars.length;
  const extra = className ? ` ${className}` : "";
  return (
    <figure className={`vista-card vista-chart${extra}`}>
      <h2>{title}</h2>
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${title}: ${bars.map((b) => `${b.label}, ${formatCount(b.value)}`).join("; ")}`}
      >
        {bars.map((b, i) => {
          const h = (b.value / max) * 38;
          return (
            <rect
              key={b.label}
              x={i * width + width * 0.15}
              y={40 - h}
              width={width * 0.7}
              height={h}
            >
              <title>{`${b.label}: ${formatCount(b.value)}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="vista-axis">
        <span>{bars[0]?.label}</span>
        <span>{bars.at(-1)?.label}</span>
      </div>
      <figcaption>
        {caption} Total: {formatCount(total)}.
      </figcaption>
      {more && <p className="vista-chart-more">{more}</p>}
    </figure>
  );
}

function Actors({ actors, go }: { actors: Summary["actors"]; go: Go }) {
  return (
    <section className="vista-card report-page">
      <h2>Actores más conectados</h2>
      {actors.length === 0 ? (
        <p className="muted">Todavía no hay relaciones en esta área.</p>
      ) : (
        <ol className="vista-list">
          {actors.map((a) => (
            <li key={a.id}>
              <span>
                <PlaceLink to={{ page: "red", node: a.id }} go={go}>
                  {a.name}
                </PlaceLink>{" "}
                <span className="muted">{typeName(a.type)}</span>
              </span>
              <span className="vista-count">
                {a.degree === 1 ? "1 relación" : `${a.degree} relaciones`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Facts({ facts }: { facts: Summary["factsByType"] }) {
  return (
    <section className="vista-card">
      <h2>Hechos por tipo</h2>
      {facts.length === 0 ? (
        <p className="muted">Todavía no hay hechos en la red.</p>
      ) : (
        <ul className="vista-list">
          {facts.map((f) => (
            <li key={f.type}>
              <span>{typeName(f.type)}</span>
              <span className="vista-count">{formatCount(f.count)}</span>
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
  year: "numeric",
  timeZone: "UTC",
});

function Recent({ recent }: { recent: Summary["recent"] }) {
  return (
    <section className="vista-card vista-wide report-page">
      <h2>Últimas notas</h2>
      {recent.length === 0 ? (
        <p className="muted">Todavía no hay notas recogidas.</p>
      ) : (
        <ul className="vista-list">
          {recent.map((d) => (
            <li key={d.id}>
              {/^https?:\/\//.test(d.ref) ? (
                <a href={d.ref} target="_blank" rel="noreferrer">
                  {d.title}
                </a>
              ) : (
                <span>{d.title}</span>
              )}
              <span className="muted">
                {d.outlet}
                {d.published && ` · ${DAY.format(new Date(d.published))}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
