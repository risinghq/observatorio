import { useEffect, useState } from "react";

import {
  apiGet,
  confidenceName,
  DOMAIN_NAMES,
  domainName,
  EDGE_TYPE_NAMES,
  typeName,
} from "../api.ts";
import { PlaceLink } from "../PlaceLink.tsx";
import { placeUrl, type Go } from "../router.ts";

type NodeHit = {
  id: number;
  name: string;
  type: string;
  departamento: string | null;
  degree?: number;
};

type Evidence = {
  edgeId: number;
  documentId: number | null;
  ref: string | null;
  outlet: string | null;
  published: string | null;
  title: string | null;
  confidence: string;
  reviewed: boolean;
  excerpt: string;
};

type Relation = {
  id: number;
  type: string;
  direction: "out" | "in";
  other: NodeHit;
  validFrom: string | null;
  validTo: string | null;
  confidence: string | null;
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
  if (term === null) {
    params.set("limit", "12");
    return `/api/v1/actors?${params}`;
  }
  params.set("q", term);
  return `/api/v1/nodes?${params}`;
}

const SEARCH_DELAY_MS = 250;
const GROUP_PREVIEW = 8;
const EGO_LIMIT = 24;

export function RedPage({
  go,
  area,
  node,
}: {
  go: Go;
  area?: string;
  node?: number;
}) {
  return node ? (
    <NodeProfile key={node} id={node} go={go} />
  ) : (
    <NodeSearch go={go} area={area} />
  );
}

function nodeMeta(n: { type: string; departamento: string | null }) {
  return [typeName(n.type), n.departamento].filter(Boolean).join(" · ");
}

function NodeSearch({ go, area }: { go: Go; area?: string }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Keyed<NodeHit[]> | null>(null);
  const term = query.trim();
  const searching = term.length >= 2;
  const path = searchPath(area, searching ? term : null);
  const hits = loaded(result, path);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        apiGet<{ nodes?: NodeHit[]; actors?: NodeHit[] }>(path)
          .then((r) => {
            const data = r.nodes ?? r.actors ?? [];
            if (live) setResult({ key: path, load: { kind: "ready", data } });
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

  return (
    <section className="red-search">
      <h1>Red</h1>
      <div className="red-search-bar">
        <label className="grow">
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
      <h2>{searching ? "Resultados" : "Más conectados"}</h2>
      {hits.kind === "loading" && <p className="muted">Buscando…</p>}
      {hits.kind === "failed" && (
        <p className="error" role="alert">
          No se pudo buscar. Revisa la conexión e inténtalo otra vez.
        </p>
      )}
      {hits.kind === "ready" && hits.data.length === 0 && (
        <p className="muted">
          {searching
            ? `Nada coincide con «${term}». Prueba con otra grafía o un alias.`
            : "Esta área todavía no tiene vínculos."}
        </p>
      )}
      {hits.kind === "ready" && hits.data.length > 0 && (
        <ul className="node-list">
          {hits.data.map((n) => (
            <li key={n.id}>
              <PlaceLink to={{ page: "red", node: n.id }} go={go}>
                {n.name}
              </PlaceLink>
              <span className="muted">{nodeMeta(n)}</span>
              {n.degree !== undefined && (
                <span className="node-count">
                  {n.degree} {n.degree === 1 ? "vínculo" : "vínculos"}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="red-export">
        <a href="/api/v1/export.xlsx" download>
          Descargar la red en Excel
        </a>
      </p>
    </section>
  );
}

function NodeProfile({ id, go }: { id: number; go: Go }) {
  const [result, setResult] = useState<Keyed<Profile> | null>(null);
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

  const back = (
    <PlaceLink to={{ page: "red" }} go={go} className="back-link">
      ← Red
    </PlaceLink>
  );

  if (load.kind === "loading")
    return (
      <section className="profile">
        {back}
        <p className="muted">Cargando…</p>
      </section>
    );
  if (load.kind === "missing")
    return (
      <section className="profile">
        {back}
        <h1>Este nodo ya no existe</h1>
        <p>
          Pudo fusionarse con otro durante la revisión. Búscalo por su nombre en
          la red.
        </p>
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
        <h1>{node.name}</h1>
        <p className="muted">
          {[nodeMeta(node), node.domains.map(domainName).join(", ") || null]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {node.aliases.length > 0 && (
          <p className="profile-aliases">También: {node.aliases.join(", ")}</p>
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
      </header>
      {relations.length === 0 ? (
        <p className="muted">
          Todavía no tiene vínculos. Aparecerán cuando una noticia lo relacione
          con otro actor.
        </p>
      ) : (
        <div className="profile-body">
          <RelationGroups node={node} relations={relations} go={go} />
          <EgoGraph node={node} relations={relations} go={go} />
        </div>
      )}
    </article>
  );
}

/** One neighbour per node, keeping its strongest relation. */
function neighbours(relations: Relation[]) {
  const byId = new Map<number, { other: NodeHit; reviewed: boolean }>();
  for (const r of relations) {
    const seen = byId.get(r.other.id);
    if (!seen) byId.set(r.other.id, { other: r.other, reviewed: r.reviewed });
    else seen.reviewed ||= r.reviewed;
  }
  return [...byId.values()];
}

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
  const size = 480;
  const c = size / 2;
  // Leaves room outside the circle for a 22-character label.
  const radius = size / 2 - 110;
  return (
    <figure className="ego" aria-label={`Vecinos de ${node.name}`}>
      <svg viewBox={`0 0 ${size} ${size}`}>
        {shown.map(({ other, reviewed }, i) => {
          const angle = (2 * Math.PI * i) / shown.length - Math.PI / 2;
          const x = c + radius * Math.cos(angle);
          const y = c + radius * Math.sin(angle);
          const anchor =
            Math.abs(Math.cos(angle)) < 0.2
              ? "middle"
              : Math.cos(angle) > 0
                ? "start"
                : "end";
          const dx = anchor === "start" ? 9 : anchor === "end" ? -9 : 0;
          const dy = anchor === "middle" ? (Math.sin(angle) > 0 ? 20 : -12) : 4;
          return (
            <g key={other.id}>
              <line
                x1={c}
                y1={c}
                x2={x}
                y2={y}
                className={reviewed ? "ego-edge" : "ego-edge unreviewed"}
              />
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
                <circle cx={x} cy={y} r={6} />
                <text x={x + dx} y={y + dy} textAnchor={anchor}>
                  {other.name.length > 22
                    ? `${other.name.slice(0, 21)}…`
                    : other.name}
                </text>
              </a>
            </g>
          );
        })}
        <circle cx={c} cy={c} r={10} className="ego-centre" />
      </svg>
      <figcaption className="muted">
        {all.length > shown.length
          ? `Los ${shown.length} primeros de ${all.length} vecinos. `
          : ""}
        Línea continua: revisado. Línea discontinua ámbar: propuesto por la
        lectura automática, sin revisar.
      </figcaption>
    </figure>
  );
}

function groupRelations(relations: Relation[]) {
  const groups = new Map<string, Relation[]>();
  for (const r of relations) {
    const key = `${r.direction}:${r.type}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
}

function groupTitle(name: string, direction: string, type: string) {
  const verb = EDGE_TYPE_NAMES[type] ?? type;
  return direction === "out"
    ? `${name} ${verb.toLowerCase()}`
    : `${verb} ${name}`;
}

function RelationGroups({
  node,
  relations,
  go,
}: {
  node: Profile["node"];
  relations: Relation[];
  go: Go;
}) {
  return (
    <div className="relation-groups">
      {groupRelations(relations).map(([key, rows]) => (
        <RelationGroup
          key={key}
          title={groupTitle(node.name, rows[0]!.direction, rows[0]!.type)}
          rows={rows}
          go={go}
        />
      ))}
    </div>
  );
}

function RelationGroup({
  title,
  rows,
  go,
}: {
  title: string;
  rows: Relation[];
  go: Go;
}) {
  const [open, setOpen] = useState(false);
  const shown = open ? rows : rows.slice(0, GROUP_PREVIEW);
  return (
    <section className="relation-group">
      <h2>
        {title} <span className="node-count">{rows.length}</span>
      </h2>
      <ul>
        {shown.map((r) => (
          <RelationItem key={r.id} relation={r} go={go} />
        ))}
      </ul>
      {rows.length > shown.length && (
        <button type="button" className="link" onClick={() => setOpen(true)}>
          Ver las {rows.length}
        </button>
      )}
    </section>
  );
}

function period(r: Relation) {
  if (!r.validFrom && !r.validTo) return null;
  return `${r.validFrom ?? "…"} – ${r.validTo ?? "hoy"}`;
}

function RelationItem({ relation: r, go }: { relation: Relation; go: Go }) {
  return (
    <li className="relation">
      <div className="relation-head">
        <PlaceLink to={{ page: "red", node: r.other.id }} go={go}>
          {r.other.name}
        </PlaceLink>
        <span className="muted">{nodeMeta(r.other)}</span>
        {!r.reviewed && <span className="chip warn">Sin revisar</span>}
      </div>
      <p className="muted relation-meta">
        {[confidenceName(r.confidence), period(r)].filter(Boolean).join(" · ")}
      </p>
      {r.evidence.length > 0 && (
        <details className="relation-evidence">
          <summary>
            {r.evidence.length === 1
              ? "1 fuente"
              : `${r.evidence.length} fuentes`}
          </summary>
          <ul>
            {r.evidence.map((ev, i) => (
              <EvidenceItem key={i} ev={ev} />
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function EvidenceItem({ ev }: { ev: Evidence }) {
  const source = ev.documentId === null ? "Fuente eliminada" : ev.title;
  return (
    <li className="evidence">
      <p>
        {ev.ref?.startsWith("http") && ev.documentId !== null ? (
          <a href={ev.ref} target="_blank" rel="noreferrer">
            {source ?? ev.ref}
          </a>
        ) : (
          <span>{source ?? ev.ref ?? "Sin título"}</span>
        )}
      </p>
      <p className="muted">
        {[ev.outlet, ev.published?.slice(0, 10), confidenceName(ev.confidence)]
          .filter(Boolean)
          .join(" · ")}
        {!ev.reviewed && " · sin revisar"}
      </p>
      {ev.excerpt && <blockquote className="excerpt">{ev.excerpt}</blockquote>}
    </li>
  );
}
