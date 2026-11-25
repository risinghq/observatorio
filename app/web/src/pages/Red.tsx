import Graph from "graphology";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Sigma from "sigma";

import {
  apiGet,
  apiSend,
  confidenceName,
  CONFIDENCE_NAMES,
  DOMAIN_NAMES,
  domainName,
  EDGE_TYPE_NAMES,
  hasRole,
  typeName,
  TYPE_NAMES,
  type Me,
} from "../api.ts";
import { focusPartition } from "../graph-focus.ts";

type GraphNode = {
  id: number;
  name: string;
  type: string;
  departamento: string | null;
  colour: string;
  degree: number;
  x: number | null;
  y: number | null;
};

type GraphEdge = {
  id: number;
  source: number;
  target: number;
  type: string;
  confidence: { code: string; rank: number; lineStyle: string } | null;
  reviewed: boolean;
};

// Edges only the machine pass vouches for draw in amber, so a reader tells
// a harvest's guesses from reviewed facts.
const EDGE_HUE = { reviewed: "0.55 0.03 255", unreviewed: "0.68 0.14 70" };

type Catalogs = {
  node_types: { domain: string; code: string; colour: string }[];
  edge_types: { domain: string; code: string }[];
  confidence_levels: { domain: string; code: string; rank: number }[];
};

type NodeDetail = {
  node: {
    id: number;
    name: string;
    type: string;
    domains: string[];
    departamento: string | null;
    aliases: { alias: string }[];
    attributes: { key: string; value: string }[];
  };
  nodes: { id: number; name: string }[];
  edges: {
    id: number;
    sourceId: number;
    targetId: number;
    type: string;
    typeDomain: string;
    validFrom: string | null;
    validTo: string | null;
    confidence: { code: string; rank: number; lineStyle: string } | null;
    evidence: {
      documentId: number;
      ref: string;
      outlet: string | null;
      published: string | null;
      title: string;
      summary: string | null;
      confidence: string;
      excerpt: string;
      reviewed: boolean;
    }[];
  }[];
};

type Stats = {
  nodes: number;
  edges: number;
  documents: number;
  edgesByTopConfidence: Record<string, number>;
};

const FILTERS_INIT = {
  domain: "",
  type: "",
  departamento: "",
  confidence: "",
  from: "",
  to: "",
  hops: "1",
};

function fallbackPosition(id: number): { x: number; y: number } {
  const t = (((id * 2654435761) ^ ((id * 2654435761) >>> 16)) % 6283) / 1000;
  return { x: Math.cos(t) * 200, y: Math.sin(t) * 200 };
}

export function RedPage({
  me,
  domain = "",
}: {
  me: Me | null;
  domain?: string;
}) {
  const [filters, setFilters] = useState({ ...FILTERS_INIT, domain });
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [data, setData] = useState<{
    nodes: GraphNode[];
    edges: GraphEdge[];
  }>({ nodes: [], edges: [] });
  const [stats, setStats] = useState<Stats | null>(null);
  const [departamentos, setDepartamentos] = useState<string[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  const [detail, setDetail] = useState<NodeDetail | null>(null);
  const [note, setNote] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const liveRef = useRef<{
    focus: number | null;
    partition: ReturnType<typeof focusPartition> | null;
  }>({ focus: null, partition: null });

  useEffect(() => {
    apiGet<Catalogs>("/api/v1/catalogs")
      .then(setCatalogs)
      .catch(() => {});
    apiGet<Stats>("/api/v1/stats")
      .then(setStats)
      .catch(() => {});
    apiGet<{ nodes: { departamento: string | null }[] }>("/api/v1/nodes")
      .then((d) =>
        setDepartamentos(
          [
            ...new Set(d.nodes.map((n) => n.departamento).filter(Boolean)),
          ].sort() as string[],
        ),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v) params.set(k, v);
    }
    apiGet<{ nodes: GraphNode[]; edges: GraphEdge[] }>(
      `/api/v1/graph?${params}`,
    )
      .then(setData)
      .catch(() => setData({ nodes: [], edges: [] }));
  }, [filters]);

  const partition = useMemo(
    () =>
      focusPartition(
        data.nodes.map((n) => n.id),
        data.edges.map((e) => ({ source: e.source, target: e.target })),
        focus,
      ),
    [data, focus],
  );

  const drawEdges = useCallback(() => {
    const sigma = sigmaRef.current;
    const canvas = canvasRef.current;
    if (!sigma || !canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const graph = graphRef.current;
    if (!graph) return;
    data.edges.forEach((e, i) => {
      const s = sigma.graphToViewport({
        x: graph.getNodeAttribute(String(e.source), "x"),
        y: graph.getNodeAttribute(String(e.source), "y"),
      });
      const t = sigma.graphToViewport({
        x: graph.getNodeAttribute(String(e.target), "x"),
        y: graph.getNodeAttribute(String(e.target), "y"),
      });
      const { focus: liveFocus, partition: livePartition } = liveRef.current;
      const bright =
        liveFocus === null || (livePartition?.brightEdges.has(i) ?? true);
      const hue = e.reviewed ? EDGE_HUE.reviewed : EDGE_HUE.unreviewed;
      ctx.strokeStyle = `oklch(${hue} / ${bright ? 0.7 : 0.08})`;
      ctx.lineWidth = bright ? 1.5 : 1;
      const style = e.confidence?.lineStyle ?? "solid";
      ctx.setLineDash(
        style === "dashed" ? [6, 4] : style === "dotted" ? [2, 4] : [],
      );
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
    });
    ctx.setLineDash([]);
  }, [data.edges]);

  useEffect(() => {
    liveRef.current = { focus, partition };
    sigmaRef.current?.refresh();
    drawEdges();
  }, [focus, partition, drawEdges]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const graph = new Graph();
    const maxDeg = Math.max(1, ...data.nodes.map((n) => n.degree));
    for (const n of data.nodes) {
      const pos =
        n.x !== null && n.y !== null
          ? { x: n.x, y: n.y }
          : fallbackPosition(n.id);
      graph.addNode(String(n.id), {
        ...pos,
        label: n.name,
        size: 4 + 8 * Math.sqrt(n.degree / maxDeg),
        color: n.colour,
      });
    }
    graphRef.current = graph;
    const sigma = new Sigma(graph, container, {
      labelRenderedSizeThreshold: 7,
      defaultNodeColor: "#888",
    });
    sigmaRef.current = sigma;
    sigma.setSetting("nodeReducer", (node, attrs) => {
      const { focus: liveFocus, partition: livePartition } = liveRef.current;
      const id = Number(node);
      if (
        liveFocus !== null &&
        livePartition &&
        !livePartition.bright.has(id)
      ) {
        return { ...attrs, color: "#d8d8d8", label: "" };
      }
      return attrs;
    });
    sigma.on("clickNode", ({ node }) => setFocus(Number(node)));
    sigma.on("clickStage", () => setFocus(null));
    sigma.on("afterRender", drawEdges);
    sigma.getCamera().on("updated", drawEdges);
    drawEdges();
    return () => {
      sigma.kill();
      sigmaRef.current = null;
      graphRef.current = null;
    };
  }, [data, drawEdges]);

  useEffect(() => {
    if (focus === null) return;
    apiGet<NodeDetail>(`/api/v1/nodes/${focus}?hops=1`)
      .then(setDetail)
      .catch(() => setDetail(null));
  }, [focus]);

  const recompute = () => {
    apiSend("/api/v1/layout/recompute", "POST")
      .then(() => {
        setNote("Disposición recalculada.");
        setFilters((f) => ({ ...f }));
      })
      .catch((e: Error) => setNote(e.message));
  };

  // Without a domain filter every catalog lists its types, so a code repeats.
  const nodeTypes = [
    ...new Map(
      (catalogs?.node_types ?? [])
        .filter((t) => !filters.domain || t.domain === filters.domain)
        .map((t) => [t.code, t]),
    ).values(),
  ];
  const confidences = catalogs?.confidence_levels.filter(
    (c) => !filters.domain || c.domain === filters.domain,
  );
  const judicialShare = stats
    ? Math.round(
        ((stats.edgesByTopConfidence["judicial"] ?? 0) /
          Math.max(1, stats.edges)) *
          100,
      )
    : 0;

  const set = (k: keyof typeof FILTERS_INIT) => (v: string) =>
    setFilters((f) => ({ ...f, [k]: v }));

  return (
    <div className="red-page">
      <search className="filter-bar">
        <label>
          Dominio
          <select
            value={filters.domain}
            onChange={(e) => set("domain")(e.target.value)}
          >
            <option value="">Todos</option>
            {Object.entries(DOMAIN_NAMES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tipo
          <select
            value={filters.type}
            onChange={(e) => set("type")(e.target.value)}
          >
            <option value="">Todos</option>
            {nodeTypes.map((t) => (
              <option key={t.code} value={t.code}>
                {TYPE_NAMES[t.code] ?? t.code}
              </option>
            ))}
          </select>
        </label>
        <label>
          Departamento
          <select
            value={filters.departamento}
            onChange={(e) => set("departamento")(e.target.value)}
          >
            <option value="">Todos</option>
            {departamentos.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label>
          Confianza
          <select
            value={filters.confidence}
            onChange={(e) => set("confidence")(e.target.value)}
          >
            <option value="">Cualquiera</option>
            {(confidences ?? []).map((c) => (
              <option key={`${c.domain}/${c.code}`} value={c.code}>
                {CONFIDENCE_NAMES[c.code] ?? c.code}
              </option>
            ))}
          </select>
        </label>
        <label>
          Desde
          <input
            type="date"
            value={filters.from}
            onChange={(e) => set("from")(e.target.value)}
          />
        </label>
        <label>
          Hasta
          <input
            type="date"
            value={filters.to}
            onChange={(e) => set("to")(e.target.value)}
          />
        </label>
        <label>
          Saltos
          <select
            value={filters.hops}
            onChange={(e) => set("hops")(e.target.value)}
          >
            <option value="1">1</option>
            <option value="2">2</option>
          </select>
        </label>
        <a
          className="button"
          href="/api/v1/export.xlsx"
          download
          title="Toda la red, con su confianza, evidencia y revisión"
        >
          Descargar en Excel
        </a>
        {hasRole(me, "admin") && (
          <button type="button" onClick={recompute}>
            Recalcular disposición
          </button>
        )}
      </search>
      {note && <output className="batch-result">{note}</output>}
      <div className="graph-wrap">
        <canvas ref={canvasRef} className="edge-layer" aria-hidden="true" />
        <div
          ref={containerRef}
          className="sigma-container"
          aria-label="Red de actores"
        />
        {focus !== null && detail !== null && detail.node.id === focus && (
          <aside className="side-panel" aria-label="Detalle del nodo">
            <button
              type="button"
              className="close"
              onClick={() => setFocus(null)}
              aria-label="Cerrar detalle"
            >
              ×
            </button>
            <h3>{detail.node.name}</h3>
            <p className="muted">
              {typeName(detail.node.type)}
              {detail.node.domains.length > 0
                ? ` · ${detail.node.domains.map(domainName).join(", ")}`
                : ""}
              {detail.node.departamento ? ` · ${detail.node.departamento}` : ""}
            </p>
            {detail.node.aliases.length > 0 && (
              <p className="muted">
                También: {detail.node.aliases.map((a) => a.alias).join(", ")}
              </p>
            )}
            <h4>Vínculos</h4>
            {detail.edges.map((e) => {
              const other =
                e.sourceId === detail.node.id
                  ? detail.nodes.find((n) => n.id === e.targetId)?.name
                  : detail.nodes.find((n) => n.id === e.sourceId)?.name;
              const sentence =
                e.sourceId === detail.node.id
                  ? `${detail.node.name} ${EDGE_TYPE_NAMES[e.type] ?? e.type} ${other ?? "?"}`
                  : `${other ?? "?"} ${EDGE_TYPE_NAMES[e.type] ?? e.type} ${detail.node.name}`;
              return (
                <div key={e.id} className="edge-card">
                  <p>{sentence}</p>
                  <p className="muted">
                    Confianza {confidenceName(e.confidence?.code)}
                    {e.validFrom || e.validTo
                      ? ` · ${e.validFrom ?? "?"} a ${e.validTo ?? "?"}`
                      : ""}
                  </p>
                  {e.evidence.map((ev, i) => (
                    <div key={i} className="doc-card">
                      <p className="muted">
                        {ev.published ?? "s/f"} · {ev.outlet ?? "—"}
                        {!ev.reviewed && (
                          <span className="warn"> · Sin revisar</span>
                        )}
                      </p>
                      <p>
                        {ev.ref.startsWith("http") ? (
                          <a href={ev.ref} target="_blank" rel="noreferrer">
                            {ev.title}
                          </a>
                        ) : (
                          ev.title
                        )}
                      </p>
                      {ev.summary && <p className="muted">{ev.summary}</p>}
                      {ev.excerpt && <p className="excerpt">«{ev.excerpt}»</p>}
                    </div>
                  ))}
                </div>
              );
            })}
            {detail.edges.length === 0 && (
              <p className="muted">Sin vínculos visibles.</p>
            )}
          </aside>
        )}
      </div>
      {stats && (
        <footer className="stats-bar">
          {stats.nodes} nodos · {stats.edges} vínculos · {stats.documents}{" "}
          documentos · {judicialShare}% con confianza judicial ·{" "}
          <span className="legend-unreviewed">ámbar</span>: hechos de la cosecha
          sin revisar
        </footer>
      )}
    </div>
  );
}
