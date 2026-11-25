import { useEffect, useRef, useState } from "react";

import {
  apiGet,
  confidenceName,
  DOMAIN_NAMES,
  domainName,
  EDGE_TYPE_NAMES,
  typeName,
} from "../api.ts";
import { formatCount } from "../map/data.ts";
import { PlaceLink } from "../PlaceLink.tsx";
import { placeUrl, type Go } from "../router.ts";
import { ReviewedMeter } from "./Vistas.tsx";

/** The network's size, from `/api/v1/network`. */
export type NetworkTotals = {
  nodes: number;
  edges: number;
  reviewed: number;
  dataAsOf: string | null;
};

type NetworkNode = {
  id: number;
  name: string;
  type: string;
  departamento: string | null;
  degree: number;
  reviewed: number;
  domains: string[];
  /** The alias the search matched, when the name did not. */
  alias: string | null;
};

type Evidence = {
  edgeId: number;
  documentId: number | null;
  ref: string | null;
  outlet: string | null;
  published: string | null;
  title: string | null;
  confidence: string;
  rank: number;
  reviewed: boolean;
  excerpt: string;
};

type Relation = {
  id: number;
  typeDomain: string;
  type: string;
  direction: "out" | "in";
  other: {
    id: number;
    name: string;
    type: string;
    departamento: string | null;
  };
  validFrom: string | null;
  validTo: string | null;
  confidence: string | null;
  rank: number | null;
  reviewed: boolean;
  evidence: Evidence[];
};

type Profile = {
  node: {
    id: number;
    name: string;
    type: string;
    departamento: string | null;
    notes: string | null;
    domains: string[];
    aliases: string[];
    attributes: { key: string; value: string }[];
  };
  relations: Relation[];
};

type Level = { domain: string; code: string; rank: number; criterion: string };

type Load<T> =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ready"; data: T };

/** A response with the request it answers, so a stale one reads as loading. */
type Keyed<T> = { key: string; load: Load<T> };

function loaded<T>(result: Keyed<T> | null, key: string): Load<T> {
  return result?.key === key ? result.load : { kind: "loading" };
}

/** The search for `term` in an area, or with no term its most connected actors. */
function searchPath(area: string | undefined, term: string | null) {
  const params = new URLSearchParams();
  if (area) params.set("domain", area);
  if (term !== null) params.set("q", term);
  const query = params.toString();
  return query ? `/api/v1/network/nodes?${query}` : "/api/v1/network/nodes";
}

const SEARCH_DELAY_MS = 250;
const GROUP_PREVIEW = 8;
const EGO_LIMIT = 24;

export function RedPage({
  go,
  area,
  node,
  totals,
}: {
  go: Go;
  area?: string;
  node?: number;
  totals: NetworkTotals | null;
}) {
  return node ? (
    <NodeProfile key={node} id={node} go={go} />
  ) : (
    <NodeSearch key={area ?? ""} go={go} area={area} totals={totals} />
  );
}

function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

function NodeSearch({
  go,
  area,
  totals,
}: {
  go: Go;
  area?: string;
  totals: NetworkTotals | null;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Keyed<NetworkNode[]> | null>(null);
  const term = query.trim();
  const searching = term.length >= 2;
  const path = searchPath(area, searching ? term : null);
  const hits = loaded(result, path);
  const areaName = area ? domainName(area) : null;

  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        apiGet<{ nodes: NetworkNode[] }>(path)
          .then((r) => {
            if (live)
              setResult({ key: path, load: { kind: "ready", data: r.nodes } });
          })
          .catch(() => {
            if (live) setResult({ key: path, load: { kind: "failed" } });
          }),
      searching ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [path, searching]);

  const heading = searching
    ? hits.kind === "ready"
      ? `${plural(hits.data.length, "resultado", "resultados")} para «${term}»`
      : `Buscando «${term}»`
    : areaName
      ? `Más conectados en ${areaName}`
      : "Más conectados";

  return (
    <section className="red">
      <header className="page-head">
        <div>
          <h1>Red</h1>
          {totals && (
            <p className="answer">
              Actores, lugares y alias de todas las áreas:{" "}
              {plural(totals.nodes, "nodo", "nodos")} y{" "}
              {plural(totals.edges, "vínculo", "vínculos")}, de los cuales{" "}
              {formatCount(totals.reviewed)}{" "}
              {totals.reviewed === 1 ? "está revisado" : "están revisados"}.
            </p>
          )}
        </div>
        <a className="button" href="/api/v1/export.xlsx" download>
          Descargar la red en Excel
        </a>
      </header>
      <div className="red-search-bar">
        <label>
          <span className="visually-hidden">Buscar actor, lugar o alias</span>
          <input
            type="search"
            placeholder="Buscar actor, lugar o alias"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          <span className="visually-hidden">Área</span>
          <select
            value={area ?? ""}
            onChange={(e) =>
              go(
                e.target.value
                  ? { page: "red", area: e.target.value }
                  : { page: "red" },
              )
            }
          >
            <option value="">Todas las áreas</option>
            {Object.entries(DOMAIN_NAMES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="list-head">
        <h2>{heading}</h2>
        <span className="muted">
          {searching
            ? "nombres y alias, ordenados por vínculos"
            : "actores ordenados por número de vínculos"}
        </span>
      </div>
      {hits.kind === "loading" && (
        <p className="panel muted" aria-busy="true">
          Buscando en la red…
        </p>
      )}
      {hits.kind === "failed" && (
        <p className="error" role="alert">
          No se pudo buscar. Revisa la conexión e inténtalo otra vez.
        </p>
      )}
      {hits.kind === "ready" && hits.data.length === 0 && (
        <NoHits
          term={searching ? term : null}
          areaName={areaName}
          clear={() => setQuery("")}
          go={go}
        />
      )}
      {hits.kind === "ready" && hits.data.length > 0 && (
        <>
          <div className="panel node-table">
            <div className="node-row node-row-head" aria-hidden="true">
              <span>#</span>
              <span>Nombre</span>
              <span>Áreas</span>
              <span className="end">Vínculos</span>
            </div>
            <ol className="node-list">
              {hits.data.map((n, i) => (
                <li key={n.id}>
                  <PlaceLink
                    to={{ page: "red", node: n.id }}
                    go={go}
                    className="node-row"
                  >
                    <span className="num rank">{i + 1}</span>
                    <span className="node-name">
                      <span className="name">{n.name}</span>
                      <span className="node-meta">
                        {[typeName(n.type), n.departamento]
                          .filter(Boolean)
                          .join(" · ")}
                        {n.alias && (
                          <span className="alias-note">
                            {" "}
                            · coincide con el alias «{n.alias}»
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="node-areas">
                      {n.domains.map(domainName).join(", ")}
                    </span>
                    <span className="node-links">
                      <span>
                        <span className="num">{formatCount(n.degree)}</span>{" "}
                        <span className="muted">
                          · {formatCount(n.reviewed)} revisados
                        </span>
                      </span>
                      <ReviewedMeter reviewed={n.reviewed} total={n.degree} />
                    </span>
                  </PlaceLink>
                </li>
              ))}
            </ol>
          </div>
          <p className="legend" aria-hidden="true">
            <span className="swatch reviewed" />
            vínculos revisados
            <span className="swatch unreviewed" />
            propuestos por la lectura automática, sin revisar
          </p>
        </>
      )}
    </section>
  );
}

function NoHits({
  term,
  areaName,
  clear,
  go,
}: {
  term: string | null;
  areaName: string | null;
  clear: () => void;
  go: Go;
}) {
  if (term === null) {
    return (
      <div className="panel empty-state">
        <h3>Esta área todavía no tiene vínculos</h3>
        <p>
          Aparecerán cuando la lectura de las notas relacione a sus actores.
        </p>
        <PlaceLink to={{ page: "red" }} go={go} className="button">
          Ver todas las áreas
        </PlaceLink>
      </div>
    );
  }
  return (
    <div className="panel empty-state">
      <h3>No hay actores, lugares ni alias que coincidan con «{term}»</h3>
      <p>
        La búsqueda incluye los nombres y todos los alias registrados
        {areaName && ` dentro del área ${areaName}`}. Si el nombre aparece en la
        prensa pero no aquí, puede que la nota aún no se haya leído.
      </p>
      <div className="actions">
        {areaName && (
          <PlaceLink to={{ page: "red" }} go={go} className="button primary">
            Buscar en todas las áreas
          </PlaceLink>
        )}
        <button type="button" onClick={clear}>
          Volver a Más conectados
        </button>
      </div>
    </div>
  );
}

function NodeProfile({ id, go }: { id: number; go: Go }) {
  const [result, setResult] = useState<Keyed<Profile> | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [attempt, setAttempt] = useState(0);
  const key = `${id}#${attempt}`;
  const load = loaded(result, key);

  useEffect(() => {
    let live = true;
    const settle = (next: Load<Profile>) => {
      if (live) setResult({ key, load: next });
    };
    fetch(`/api/v1/nodes/${id}`)
      .then(async (res) => {
        if (res.status === 404) return settle({ kind: "missing" });
        if (!res.ok) return settle({ kind: "failed" });
        settle({ kind: "ready", data: (await res.json()) as Profile });
      })
      .catch(() => settle({ kind: "failed" }));
    return () => {
      live = false;
    };
  }, [id, key]);

  useEffect(() => {
    apiGet<{ confidence_levels: Level[] }>("/api/v1/catalogs")
      .then((c) => setLevels(c.confidence_levels))
      .catch(() => setLevels([]));
  }, []);

  const back = (
    <PlaceLink to={{ page: "red" }} go={go} className="back-link">
      ← Red
    </PlaceLink>
  );

  if (load.kind === "loading")
    return (
      <section className="profile">
        {back}
        <p className="muted" aria-busy="true">
          Cargando relaciones y evidencia…
        </p>
      </section>
    );
  if (load.kind === "missing")
    return (
      <section className="profile">
        {back}
        <div className="panel empty-state">
          <h1>Este nodo ya no existe</h1>
          <p>
            Pudo fusionarse con otro durante la revisión. Búscalo por su nombre
            en la red.
          </p>
        </div>
      </section>
    );
  if (load.kind === "failed")
    return (
      <section className="profile">
        {back}
        <p className="error" role="alert">
          No se pudo cargar este nodo.{" "}
          <button
            type="button"
            className="link"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Reintentar
          </button>
        </p>
      </section>
    );

  const { node, relations } = load.data;
  return (
    <article className="profile">
      {back}
      <header className="profile-head">
        <div className="profile-title">
          <h1>{node.name}</h1>
          <p className="profile-kind">
            <span className="profile-type">
              {[typeName(node.type), node.departamento]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {node.domains.map((d) => (
              <span key={d} className="tag">
                {domainName(d)}
              </span>
            ))}
          </p>
          {node.aliases.length > 0 && (
            <p className="profile-aliases">
              También conocido como: <span>{node.aliases.join(", ")}</span>
            </p>
          )}
          {node.attributes.length > 0 && (
            <dl className="profile-attributes">
              {node.attributes.map((a) => (
                <div key={a.key}>
                  <dt>{a.key}</dt>
                  <dd>{a.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {node.notes && <p className="profile-notes">{node.notes}</p>}
          <p className="answer">{profileAnswer(relations, levels)}</p>
        </div>
        {relations.length > 0 && (
          <button
            type="button"
            className="primary"
            onClick={() => window.print()}
          >
            Imprimir ficha
          </button>
        )}
      </header>
      {relations.length === 0 ? (
        <div className="panel empty-state">
          <h3>Este actor aún no tiene relaciones</h3>
          <p>
            Aparece en la red porque una nota lo menciona, pero nadie ha
            registrado ni la lectura automática ha propuesto vínculos con otros
            actores, lugares o hechos.
          </p>
          <PlaceLink to={{ page: "red" }} go={go} className="button">
            Volver a la red
          </PlaceLink>
        </div>
      ) : (
        <div className="profile-body">
          <Relations
            node={node}
            relations={relations}
            levels={levels}
            go={go}
          />
          <aside className="profile-aside">
            <EgoGraph node={node} relations={relations} go={go} />
            <ConfidenceGuide relations={relations} levels={levels} />
          </aside>
        </div>
      )}
    </article>
  );
}

/** How many relations a reader can lean on, in two sentences. */
export function profileAnswer(relations: Relation[], levels: Level[]): string {
  if (relations.length === 0) return "Sin relaciones registradas.";
  const reviewed = relations.filter((r) => r.reviewed);
  const first = `${plural(relations.length, "relación", "relaciones")}: ${formatCount(reviewed.length)} ${reviewed.length === 1 ? "revisada" : "revisadas"} y ${formatCount(relations.length - reviewed.length)} sin revisar.`;
  const strongest = reviewed.filter((r) => r.rank === 1);
  const names = [
    ...new Set(
      levels
        .filter(
          (l) =>
            l.rank === 1 && relations.some((r) => r.typeDomain === l.domain),
        )
        .map((l) => confidenceName(l.code)),
    ),
  ];
  const level = names.length > 0 ? names.join(" u ") : "la más alta";
  const second =
    strongest.length === 0
      ? `Ninguna relación revisada tiene aún confianza ${level}.`
      : `${plural(strongest.length, "relación revisada tiene", "relaciones revisadas tienen")} confianza ${level}.`;
  return `${first} ${second}`;
}

type Filter = "all" | "reviewed" | "unreviewed";

const FILTERS: { code: Filter; label: string }[] = [
  { code: "all", label: "Todas" },
  { code: "reviewed", label: "Revisadas" },
  { code: "unreviewed", label: "Sin revisar" },
];

function passes(filter: Filter, r: Relation): boolean {
  if (filter === "reviewed") return r.reviewed;
  if (filter === "unreviewed") return !r.reviewed;
  return true;
}

/** Reviewed relations first, then the strongest confidence. */
function byStrength(a: Relation, b: Relation): number {
  return (
    Number(b.reviewed) - Number(a.reviewed) ||
    (a.rank ?? Infinity) - (b.rank ?? Infinity)
  );
}

function groupRelations(relations: Relation[]) {
  const groups = new Map<string, Relation[]>();
  for (const r of relations) {
    const key = `${r.direction}:${r.type}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([key, rows]) => ({ key, rows: rows.sort(byStrength) }));
}

function groupTitle(name: string, direction: string, type: string) {
  const verb = EDGE_TYPE_NAMES[type] ?? type;
  return direction === "out"
    ? `${name} ${verb.toLowerCase()}`
    : `${verb} ${name}`;
}

function Relations({
  node,
  relations,
  levels,
  go,
}: {
  node: Profile["node"];
  relations: Relation[];
  levels: Level[];
  go: Go;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const groups = groupRelations(relations);
  const count = (f: Filter) => relations.filter((r) => passes(f, r)).length;
  const sections = useRef(new Map<string, HTMLElement>());
  return (
    <div className="relations">
      <div className="relation-tools">
        <fieldset className="segmented" aria-label="Mostrar">
          {FILTERS.map((f) => (
            <button
              key={f.code}
              type="button"
              aria-pressed={filter === f.code}
              onClick={() => setFilter(f.code)}
            >
              {f.label} · {formatCount(count(f.code))}
            </button>
          ))}
        </fieldset>
        {groups.length > 1 && (
          <nav className="group-jump" aria-label="Tipos de relación">
            {groups.map((g) => (
              <button
                key={g.key}
                type="button"
                className="link"
                onClick={() =>
                  sections.current
                    .get(g.key)
                    ?.scrollIntoView({ block: "start" })
                }
              >
                {EDGE_TYPE_NAMES[g.rows[0]!.type] ?? g.rows[0]!.type}{" "}
                <span className="muted">{g.rows.length}</span>
              </button>
            ))}
          </nav>
        )}
      </div>
      {groups.map((g) => (
        <RelationGroup
          key={`${g.key}/${filter}`}
          ref={(el) => {
            if (el) sections.current.set(g.key, el);
            else sections.current.delete(g.key);
          }}
          title={groupTitle(node.name, g.rows[0]!.direction, g.rows[0]!.type)}
          rows={g.rows}
          shown={g.rows.filter((r) => passes(filter, r))}
          levels={levels}
          go={go}
        />
      ))}
    </div>
  );
}

function RelationGroup({
  ref,
  title,
  rows,
  shown,
  levels,
  go,
}: {
  ref: (el: HTMLElement | null) => void;
  title: string;
  rows: Relation[];
  shown: Relation[];
  levels: Level[];
  go: Go;
}) {
  const [open, setOpen] = useState(false);
  const visible = open ? shown : shown.slice(0, GROUP_PREVIEW);
  const reviewed = rows.filter((r) => r.reviewed).length;
  return (
    <section className="relation-group" ref={ref}>
      <div className="group-head">
        <h2>{title}</h2>
        <span className="muted">
          {formatCount(reviewed)} {reviewed === 1 ? "revisada" : "revisadas"} de{" "}
          {formatCount(rows.length)}
        </span>
      </div>
      {shown.length === 0 && (
        <p className="muted">
          Ninguna relación de este tipo con el filtro actual.
        </p>
      )}
      <ul>
        {visible.map((r) => (
          <RelationItem key={r.id} relation={r} levels={levels} go={go} />
        ))}
      </ul>
      {shown.length > visible.length && (
        <button type="button" className="link" onClick={() => setOpen(true)}>
          Ver las {formatCount(shown.length - visible.length)} restantes
        </button>
      )}
    </section>
  );
}

function period(r: Relation) {
  if (!r.validFrom && !r.validTo) return null;
  return `${r.validFrom ?? "…"} – ${r.validTo ?? "hoy"}`;
}

/** Squares for a domain's levels, filled up to the relation's rank. */
function ConfidenceMeter({
  rank,
  domain,
  levels,
}: {
  rank: number | null;
  domain: string;
  levels: Level[];
}) {
  const count = levels.filter((l) => l.domain === domain).length;
  if (count === 0 || rank === null) return null;
  const filled = Math.max(0, count - rank + 1);
  return (
    <span className="confidence-meter" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={i < filled ? "on" : undefined} />
      ))}
    </span>
  );
}

function RelationItem({
  relation: r,
  levels,
  go,
}: {
  relation: Relation;
  levels: Level[];
  go: Go;
}) {
  const [open, setOpen] = useState(false);
  const sources = plural(r.evidence.length, "fuente", "fuentes");
  return (
    <li className={r.reviewed ? "relation" : "relation unreviewed"}>
      <div className="relation-head">
        <PlaceLink to={{ page: "red", node: r.other.id }} go={go}>
          {r.other.name}
        </PlaceLink>
        <span className="muted">{typeName(r.other.type)}</span>
        {period(r) && <span className="relation-date num">{period(r)}</span>}
      </div>
      <div className="relation-meta">
        <span className={r.reviewed ? "status reviewed" : "status unreviewed"}>
          {r.reviewed ? "✓ Revisada" : "Sin revisar"}
        </span>
        {r.confidence && (
          <span
            className="relation-confidence"
            title="Confianza de la fuente más fuerte"
          >
            <ConfidenceMeter
              rank={r.rank}
              domain={r.typeDomain}
              levels={levels}
            />
            Confianza: <span>{confidenceName(r.confidence)}</span>
          </span>
        )}
        {r.evidence.length > 0 && (
          <button
            type="button"
            className="link"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Ocultar" : "Ver"} {sources}
          </button>
        )}
      </div>
      {!r.reviewed && (
        <p className="relation-warning">
          Propuesta por la lectura automática de una nota. Nadie la ha
          confirmado; no la cite sin leer la fuente.
        </p>
      )}
      {open && (
        <ul className="evidence-list">
          {r.evidence.map((ev, i) => (
            <EvidenceItem key={i} ev={ev} />
          ))}
        </ul>
      )}
    </li>
  );
}

function EvidenceItem({ ev }: { ev: Evidence }) {
  const gone = ev.documentId === null;
  return (
    <li className="evidence">
      <p className="evidence-source">
        <strong>
          {gone ? "Fuente eliminada" : (ev.outlet ?? "Sin medio")}
        </strong>
        {[ev.published?.slice(0, 10), confidenceName(ev.confidence)]
          .filter(Boolean)
          .map((s) => ` · ${s}`)
          .join("")}
        {!ev.reviewed && " · sin revisar"}
      </p>
      {ev.excerpt && (
        <blockquote className="excerpt">«{ev.excerpt}»</blockquote>
      )}
      {!gone && ev.ref?.startsWith("http") && (
        <a href={ev.ref} target="_blank" rel="noreferrer">
          {ev.title ?? "Abrir la nota original"} ↗
        </a>
      )}
    </li>
  );
}

/** One neighbour per node, reviewed when any relation with it is. */
function neighbours(relations: Relation[]) {
  const byId = new Map<
    number,
    { other: Relation["other"]; reviewed: boolean }
  >();
  for (const r of [...relations].sort(byStrength)) {
    const seen = byId.get(r.other.id);
    if (!seen) byId.set(r.other.id, { other: r.other, reviewed: r.reviewed });
    else seen.reviewed ||= r.reviewed;
  }
  return [...byId.values()];
}

// The ring is taller than wide: side labels already reach the viewBox edge,
// while the unused height keeps top and bottom labels apart.
const EGO = { width: 500, height: 400, rx: 100, ry: 140, label: 18 };

function EgoGraph({
  node,
  relations,
  go,
}: {
  node: Profile["node"];
  relations: Relation[];
  go: Go;
}) {
  const all = neighbours(relations);
  const shown = all.slice(0, EGO_LIMIT);
  const cx = EGO.width / 2;
  const cy = EGO.height / 2;
  return (
    <figure className="panel ego" aria-label={`Vecinos de ${node.name}`}>
      <div className="card-head">
        <h2>Vecinos directos</h2>
        <span className="card-sub">
          {formatCount(shown.length)} de {formatCount(all.length)} vecinos
        </span>
      </div>
      <svg viewBox={`0 0 ${EGO.width} ${EGO.height}`}>
        {shown.map(({ other, reviewed }, i) => {
          const angle = -Math.PI / 2 + (2 * Math.PI * i) / shown.length;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const x = cx + EGO.rx * cos;
          const y = cy + EGO.ry * sin;
          const anchor = cos > 0.1 ? "start" : cos < -0.1 ? "end" : "middle";
          const dy = sin > 0.6 ? 10 : sin < -0.6 ? -3 : 4;
          const label =
            other.name.length > EGO.label
              ? `${other.name.slice(0, EGO.label - 1)}…`
              : other.name;
          return (
            <g key={other.id} className={reviewed ? undefined : "unreviewed"}>
              <line x1={cx} y1={cy} x2={x} y2={y} className="ego-edge" />
              <a
                href={placeUrl({ page: "red", node: other.id })}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)
                    return;
                  e.preventDefault();
                  go({ page: "red", node: other.id });
                }}
                className="ego-node"
              >
                <title>{`${other.name} (${typeName(other.type)})`}</title>
                <circle cx={x} cy={y} r={reviewed ? 5 : 4.5} />
                <text
                  x={cx + (EGO.rx + 10) * cos}
                  y={cy + (EGO.ry + 10) * sin + dy}
                  textAnchor={anchor}
                >
                  {label}
                </text>
              </a>
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r={9} className="ego-centre" />
        <text
          x={cx}
          y={cy + 24}
          textAnchor="middle"
          className="ego-centre-name"
        >
          {node.name}
        </text>
      </svg>
      <figcaption className="ego-legend">
        <span>
          <span className="line reviewed" />
          Revisada
        </span>
        <span>
          <span className="line unreviewed" />
          Sin revisar, propuesta por la lectura automática
        </span>
      </figcaption>
    </figure>
  );
}

/** The confidence levels of the domains this node's relations belong to. */
function ConfidenceGuide({
  relations,
  levels,
}: {
  relations: Relation[];
  levels: Level[];
}) {
  const domains = [...new Set(relations.map((r) => r.typeDomain))];
  const shown = domains
    .map((d) => ({
      domain: d,
      levels: levels
        .filter((l) => l.domain === d)
        .sort((a, b) => a.rank - b.rank),
    }))
    .filter((d) => d.levels.length > 0);
  if (shown.length === 0) return null;
  return (
    <section className="panel confidence-guide">
      <h3>Cómo leer la confianza</h3>
      {shown.map((d) => (
        <div key={d.domain}>
          {shown.length > 1 && <h4>{domainName(d.domain)}</h4>}
          <dl>
            {d.levels.map((l) => (
              <div key={l.code}>
                <dt>{confidenceName(l.code)}</dt>
                <dd>{l.criterion}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}
