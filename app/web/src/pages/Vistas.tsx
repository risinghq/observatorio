import { useEffect, useState } from "react";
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

/** Opens a page, handing it a domain (Red) or a modality (Mapa). */
export type Go = (page: string, value?: string) => void;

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

export function VistasPage({ me, go }: { me: Me | null; go: Go }) {
  const [views, setViews] = useState<View[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState(0);

  useEffect(() => {
    apiGet<{ views: View[] }>("/api/v1/views")
      .then((r) => setViews(r.views))
      .catch(() => setError("No se pudieron cargar las vistas."));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!views) return <p className="empty">Cargando vistas…</p>;
  if (views.length === 0) {
    return (
      <p className="empty">
        Todavía no hay vistas guardadas. Mientras tanto, la red muestra todo lo
        revisado.{" "}
        <button type="button" onClick={() => go("red")}>
          Abrir la red
        </button>
      </p>
    );
  }

  const view = views[picked] ?? views[0]!;
  return (
    <div className="page">
      {views.length > 1 && (
        <nav className="tabs" aria-label="Vistas guardadas">
          {views.map((v, i) => (
            <button
              key={`${v.domain}/${v.code}`}
              type="button"
              className={i === picked ? "tab active" : "tab"}
              aria-pressed={i === picked}
              onClick={() => setPicked(i)}
            >
              {v.name}
            </button>
          ))}
        </nav>
      )}
      <ViewSummary
        key={`${view.domain}/${view.code}`}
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
            onClick={() => go("red", view.domain)}
          >
            Abrir en la red
          </button>
          {view.series && (
            <button type="button" onClick={() => go("mapa", view.series!)}>
              Ver en el mapa
            </button>
          )}
          <button type="button" onClick={() => window.print()}>
            Imprimir informe
          </button>
        </div>
      </header>

      <div className="vista-report">
        <label htmlFor="vista-notes">Resumen del analista</label>
        <p className="vista-report-hint" id="vista-notes-hint">
          Se imprime en la portada del informe. No se guarda.
        </p>
        <textarea
          id="vista-notes"
          aria-describedby="vista-notes-hint"
          rows={4}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>

      {error && <p className="error">{error}</p>}
      {!error && !summary && <p className="empty">Cargando resumen…</p>}
      {summary && (
        <>
          <Figures
            figures={summary.figures}
            canReview={canReview}
            onReview={() => go("revision")}
          />
          <div className="vista-grid">
            <Chart
              title="Notas por semana"
              caption="Notas recogidas de la prensa revisada, por semana de publicación."
              bars={weeks}
              className="report-page"
            />
            {view.series && <OfficialSeries modality={view.series} />}
            <Actors actors={summary.actors} />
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
  canReview,
  onReview,
}: {
  figures: Summary["figures"];
  canReview: boolean;
  onReview: () => void;
}) {
  return (
    <div className="report-page">
      <h2 className="print-only">Cifras</h2>
      <dl className="vista-figures">
        <div>
          <dt>Notas recogidas</dt>
          <dd>{formatCount(figures.stories)}</dd>
        </div>
        <div>
          <dt>Notas por revisar</dt>
          <dd>
            {formatCount(figures.pending)}
            {canReview && figures.pending > 0 && (
              <button type="button" className="link" onClick={onReview}>
                Revisar
              </button>
            )}
          </dd>
        </div>
        <div>
          <dt>Nodos en la red</dt>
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

function OfficialSeries({ modality }: { modality: string }) {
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
    />
  );
}

function Chart({
  title,
  caption,
  bars,
  className,
}: {
  title: string;
  caption: string;
  bars: Bar[];
  className?: string;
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
    </figure>
  );
}

function Actors({ actors }: { actors: Summary["actors"] }) {
  return (
    <section className="vista-card report-page">
      <h2>Más conectados</h2>
      {actors.length === 0 ? (
        <p className="muted">Todavía no hay relaciones revisadas.</p>
      ) : (
        <ol className="vista-list">
          {actors.map((a) => (
            <li key={a.id}>
              <span>
                {a.name} <span className="muted">{typeName(a.type)}</span>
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
