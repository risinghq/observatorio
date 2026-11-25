import { useCallback, useEffect, useState } from "react";

import {
  apiGet,
  apiSend,
  apiUpload,
  confidenceName,
  domainName,
  EDGE_TYPE_NAMES,
  hasRole,
  typeName,
  type Me,
} from "../api.ts";

type BatchResult = {
  done: number[];
  failed: { id: number; message: string }[];
};

type Catalogs = {
  node_types: {
    domain: string;
    code: string;
    colour: string;
    is_person: boolean;
    parent: string | null;
  }[];
  edge_types: { domain: string; code: string; definition: string }[];
  confidence_levels: {
    domain: string;
    code: string;
    rank: number;
    line_style: string;
  }[];
};

function ResultLine({ result }: { result: BatchResult | null }) {
  if (!result) return null;
  return (
    <output className="batch-result">
      {result.done.length} bien
      {result.failed.length > 0 &&
        `, ${result.failed.length} con problema: ` +
          result.failed.map((f) => f.message).join("; ")}
    </output>
  );
}

function useSelection(): [Set<number>, (id: number) => void, () => void] {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const toggle = useCallback((id: number) => {
    setSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const clear = useCallback(() => setSel(new Set()), []);
  return [sel, toggle, clear];
}

function NodePicker({
  mentionId,
  query,
  onPick,
}: {
  mentionId: number;
  query: string;
  onPick: (nodeId: number) => void;
}) {
  const [cands, setCands] = useState<
    {
      node: { id: number; name: string; type: string };
      aliases: string[];
      score: number;
      aliasHit: boolean;
    }[]
  >([]);
  const [found, setFound] = useState<
    { id: number; name: string; type: string }[]
  >([]);
  useEffect(() => {
    apiGet<{ candidates: typeof cands }>(
      `/api/v1/review/mentions/${mentionId}/candidates`,
    )
      .then((d) => setCands(d.candidates))
      .catch(() => setCands([]));
  }, [mentionId]);
  const queryTrimmed = query.trim();
  useEffect(() => {
    if (queryTrimmed.length < 2) return;
    const t = setTimeout(() => {
      apiGet<{ nodes: { id: number; name: string; type: string }[] }>(
        `/api/v1/nodes?q=${encodeURIComponent(queryTrimmed)}`,
      )
        .then((d) => setFound(d.nodes.slice(0, 8)))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [queryTrimmed]);
  return (
    <div>
      {cands.length > 0 && (
        <>
          <h4>Candidatos</h4>
          <ul className="pick-list">
            {cands.map((c) => (
              <li key={c.node.id}>
                <button type="button" onClick={() => onPick(c.node.id)}>
                  <strong>{c.node.name}</strong>{" "}
                  <span className="muted">{typeName(c.node.type)}</span>
                  {c.aliasHit && <span className="chip">alias exacto</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {queryTrimmed.length >= 2 && found.length > 0 && (
        <>
          <h4>Por nombre o alias</h4>
          <ul className="pick-list">
            {found.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => onPick(n.id)}>
                  <strong>{n.name}</strong>{" "}
                  <span className="muted">{typeName(n.type)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

type Mention = {
  id: number;
  proposedName: string;
  proposedType: string | null;
  excerpt: string;
  status: string;
  nodeId: number | null;
  nodeName: string | null;
  documentTitle: string;
  documentOutlet: string | null;
  documentPublished: string | null;
  domain: string;
};

function QueuePages({
  page,
  count,
  onPage,
}: {
  page: number;
  count: number;
  onPage: (page: number) => void;
}) {
  return (
    <nav aria-label="Páginas de la cola" className="filter-bar">
      <button
        type="button"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        Anterior
      </button>
      <span>Página {page + 1}</span>
      <button
        type="button"
        disabled={count < 100}
        onClick={() => onPage(page + 1)}
      >
        Siguiente
      </button>
    </nav>
  );
}

function MentionsQueue({
  me,
  catalogs,
}: {
  me: Me | null;
  catalogs: Catalogs;
}) {
  const [rows, setRows] = useState<Mention[]>([]);
  const [page, setPage] = useState(0);
  const [sel, toggle, clear] = useSelection();
  const [result, setResult] = useState<BatchResult | null>(null);
  const [search, setSearch] = useState("");
  // The new-node edits belong to one mention; picking another starts clean.
  const [draft, setDraft] = useState({ id: 0, type: "", name: "" });
  const canWrite = hasRole(me, "analyst");

  const load = useCallback(() => {
    apiGet<{ mentions: Mention[] }>(`/api/v1/review/mentions?page=${page}`)
      .then((d) => setRows(d.mentions))
      .catch(() => setRows([]));
  }, [page]);
  useEffect(load, [load]);

  const single = sel.size === 1 ? rows.find((r) => r.id === [...sel][0]) : null;
  const domainTypes = catalogs.node_types.filter(
    (t) => t.domain === single?.domain,
  );
  const edits =
    single && draft.id === single.id ? draft : { type: "", name: "" };
  const chosenType = edits.type || single?.proposedType || "";
  const chosenName = edits.name || single?.proposedName || "";
  const edit = (change: { type?: string; name?: string }) =>
    single && setDraft({ ...edits, ...change, id: single.id });

  const run = (p: Promise<BatchResult>) =>
    p.then((r) => {
      setResult(r);
      clear();
      load();
    });

  return (
    <section aria-label="Menciones">
      {!canWrite && (
        <p className="muted">Necesitas el rol de analista para revisar.</p>
      )}
      {sel.size > 0 && canWrite && (
        <div className="batch-bar">
          <span>{sel.size} seleccionadas</span>
          <button
            type="button"
            onClick={() =>
              run(
                apiSend("/api/v1/review/mentions/discard", "POST", {
                  ids: [...sel],
                }),
              )
            }
          >
            Descartar
          </button>
        </div>
      )}
      <ResultLine result={result} />
      <QueuePages
        page={page}
        count={rows.length}
        onPage={(next) => {
          clear();
          setPage(next);
        }}
      />
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Seleccionar</span>
            </th>
            <th scope="col">Mención</th>
            <th scope="col">Contexto</th>
            <th scope="col">Documento</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id} className={sel.has(m.id) ? "selected" : ""}>
              <td>
                <input
                  type="checkbox"
                  checked={sel.has(m.id)}
                  onChange={() => toggle(m.id)}
                  aria-label={`Seleccionar ${m.proposedName}`}
                />
              </td>
              <td>
                {m.proposedName}
                {m.proposedType && (
                  <div className="muted">{typeName(m.proposedType)}</div>
                )}
              </td>
              <td className="muted">{m.excerpt}</td>
              <td>
                {m.documentTitle}
                <div className="muted">
                  {m.documentOutlet} · {m.documentPublished}
                </div>
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="muted">
                No quedan menciones por revisar.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {single && canWrite && (
        <aside className="detail-panel" aria-label="Detalle de mención">
          <h3>«{single.proposedName}»</h3>
          <p className="muted">
            {domainName(single.domain)} · {single.documentTitle}
          </p>
          <label>
            Buscar nodo por nombre o alias
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <NodePicker
            mentionId={single.id}
            query={search}
            onPick={(nodeId) =>
              run(
                apiSend("/api/v1/review/mentions/link", "POST", {
                  ids: [single.id],
                  nodeId,
                }),
              )
            }
          />
          <h4>Nodo nuevo</h4>
          <label>
            Nombre
            <input
              type="text"
              value={chosenName}
              onChange={(e) => edit({ name: e.target.value })}
            />
          </label>
          <label>
            Tipo
            <select
              value={chosenType}
              onChange={(e) => edit({ type: e.target.value })}
            >
              <option value="">Elige un tipo</option>
              {domainTypes.map((t) => (
                <option key={t.code} value={t.code}>
                  {typeName(t.code)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="primary"
            disabled={!chosenType}
            onClick={() =>
              run(
                apiSend("/api/v1/review/mentions/create", "POST", {
                  ids: [single.id],
                  type: chosenType,
                  name: chosenName,
                }),
              )
            }
          >
            Crear y vincular
          </button>
        </aside>
      )}
    </section>
  );
}

type Claim = {
  id: number;
  typeDomain: string;
  type: string;
  confidence: string;
  excerpt: string;
  hasPeriod: boolean;
  documentTitle: string;
  documentOutlet: string | null;
  documentPublished: string | null;
  subjectMentionId: number;
  subjectName: string;
  subjectLinked: string | null;
  objectMentionId: number;
  objectName: string;
  objectLinked: string | null;
};

function ClaimsQueue({ me }: { me: Me | null }) {
  const [rows, setRows] = useState<Claim[]>([]);
  const [page, setPage] = useState(0);
  const [sel, toggle, clear] = useSelection();
  const [result, setResult] = useState<BatchResult | null>(null);
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");
  const canWrite = hasRole(me, "analyst");

  const load = useCallback(() => {
    apiGet<{ claims: Claim[] }>(`/api/v1/review/claims?page=${page}`)
      .then((d) => setRows(d.claims))
      .catch(() => setRows([]));
  }, [page]);
  useEffect(load, [load]);

  const single = sel.size === 1 ? rows.find((r) => r.id === [...sel][0]) : null;
  const run = (p: Promise<BatchResult>) =>
    p.then((r) => {
      setResult(r);
      clear();
      load();
    });
  const confirmBody = () => ({
    ids: [...sel],
    ...(validFrom ? { validFrom } : {}),
    ...(validTo ? { validTo } : {}),
  });

  return (
    <section aria-label="Afirmaciones">
      {!canWrite && (
        <p className="muted">Necesitas el rol de analista para revisar.</p>
      )}
      {sel.size > 0 && canWrite && (
        <div className="batch-bar">
          <span>{sel.size} seleccionadas</span>
          <button
            type="button"
            className="primary"
            onClick={() =>
              run(
                apiSend("/api/v1/review/claims/confirm", "POST", confirmBody()),
              )
            }
          >
            Confirmar
          </button>
          <button
            type="button"
            onClick={() =>
              run(
                apiSend("/api/v1/review/claims/reject", "POST", {
                  ids: [...sel],
                }),
              )
            }
          >
            Rechazar
          </button>
        </div>
      )}
      <ResultLine result={result} />
      <QueuePages
        page={page}
        count={rows.length}
        onPage={(next) => {
          clear();
          setPage(next);
        }}
      />
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Seleccionar</span>
            </th>
            <th scope="col">Sujeto</th>
            <th scope="col">Vínculo</th>
            <th scope="col">Objeto</th>
            <th scope="col">Confianza</th>
            <th scope="col">Documento</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id} className={sel.has(c.id) ? "selected" : ""}>
              <td>
                <input
                  type="checkbox"
                  checked={sel.has(c.id)}
                  onChange={() => toggle(c.id)}
                  aria-label={`Seleccionar ${c.subjectName} ${EDGE_TYPE_NAMES[c.type] ?? c.type} ${c.objectName}`}
                />
              </td>
              <td>
                {c.subjectName}
                <div className="muted">
                  {c.subjectLinked ? `→ ${c.subjectLinked}` : "sin vincular"}
                </div>
              </td>
              <td>{EDGE_TYPE_NAMES[c.type] ?? c.type}</td>
              <td>
                {c.objectName}
                <div className="muted">
                  {c.objectLinked ? `→ ${c.objectLinked}` : "sin vincular"}
                </div>
              </td>
              <td>{confidenceName(c.confidence)}</td>
              <td>
                {c.documentTitle}
                <div className="muted">
                  {c.documentOutlet} · {c.documentPublished}
                </div>
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                No quedan afirmaciones por revisar.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {single && canWrite && (
        <aside className="detail-panel" aria-label="Detalle de afirmación">
          <h3>
            {single.subjectName} {EDGE_TYPE_NAMES[single.type] ?? single.type}{" "}
            {single.objectName}
          </h3>
          <p className="muted">«{single.excerpt}»</p>
          {(!single.subjectLinked || !single.objectLinked) && (
            <p className="warn">
              Vincula las dos menciones en la pestaña Menciones antes de
              confirmar.
            </p>
          )}
          {single.hasPeriod && (
            <>
              <label>
                Válido desde
                <input
                  type="date"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                />
              </label>
              <label>
                Válido hasta
                <input
                  type="date"
                  value={validTo}
                  onChange={(e) => setValidTo(e.target.value)}
                />
              </label>
            </>
          )}
        </aside>
      )}
    </section>
  );
}

type MachineEvidence = {
  id: number;
  edgeId: number;
  domain: string;
  type: string;
  sourceName: string;
  targetName: string;
  suggested: string | null;
  excerpt: string;
  documentRef: string | null;
  documentTitle: string | null;
  documentOutlet: string | null;
  documentPublished: string | null;
};

// The machine pass files a harvested story's facts at the weakest confidence.
// Validating sets the confidence the tagger suggested unless the reviewer
// picks one.
function EvidenceQueue({
  me,
  catalogs,
}: {
  me: Me | null;
  catalogs: Catalogs;
}) {
  const [rows, setRows] = useState<MachineEvidence[]>([]);
  const [page, setPage] = useState(0);
  const [sel, toggle, clear] = useSelection();
  const [result, setResult] = useState<BatchResult | null>(null);
  const [confidence, setConfidence] = useState("");
  const canWrite = hasRole(me, "analyst");

  const load = useCallback(() => {
    apiGet<{ evidence: MachineEvidence[] }>(
      `/api/v1/review/evidence?page=${page}`,
    )
      .then((d) => setRows(d.evidence))
      .catch(() => setRows([]));
  }, [page]);
  useEffect(load, [load]);

  const run = (p: Promise<BatchResult>) =>
    p.then((r) => {
      setResult(r);
      clear();
      load();
    });
  const domains = new Set(
    rows.filter((r) => sel.has(r.id)).map((r) => r.domain),
  );
  const levels =
    domains.size === 1
      ? catalogs.confidence_levels
          .filter((l) => domains.has(l.domain))
          .sort((a, b) => a.rank - b.rank)
      : [];

  return (
    <section aria-label="Hechos sin revisar">
      {!canWrite && (
        <p className="muted">Necesitas el rol de analista para revisar.</p>
      )}
      {sel.size > 0 && canWrite && (
        <div className="batch-bar">
          <span>{sel.size} seleccionados</span>
          {levels.length > 0 && (
            <label>
              Confianza
              <select
                value={confidence}
                onChange={(e) => setConfidence(e.target.value)}
              >
                <option value="">La sugerida</option>
                {levels.map((l) => (
                  <option key={l.code} value={l.code}>
                    {confidenceName(l.code)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="primary"
            onClick={() =>
              run(
                apiSend("/api/v1/review/evidence/validate", "POST", {
                  ids: [...sel],
                  ...(confidence && levels.length > 0 ? { confidence } : {}),
                }),
              )
            }
          >
            Validar
          </button>
          <button
            type="button"
            onClick={() =>
              run(
                apiSend("/api/v1/review/evidence/reject", "POST", {
                  ids: [...sel],
                }),
              )
            }
          >
            Descartar
          </button>
        </div>
      )}
      <ResultLine result={result} />
      <QueuePages
        page={page}
        count={rows.length}
        onPage={(next) => {
          clear();
          setPage(next);
        }}
      />
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Seleccionar</span>
            </th>
            <th scope="col">Hecho</th>
            <th scope="col">Sugerida</th>
            <th scope="col">Extracto</th>
            <th scope="col">Documento</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const label = `${e.sourceName} ${EDGE_TYPE_NAMES[e.type] ?? e.type} ${e.targetName}`;
            return (
              <tr key={e.id} className={sel.has(e.id) ? "selected" : ""}>
                <td>
                  <input
                    type="checkbox"
                    checked={sel.has(e.id)}
                    onChange={() => toggle(e.id)}
                    aria-label={`Seleccionar ${label}`}
                  />
                </td>
                <td>
                  {label}
                  <div className="muted">{domainName(e.domain)}</div>
                </td>
                <td>{e.suggested ? confidenceName(e.suggested) : "—"}</td>
                <td className="muted">«{e.excerpt}»</td>
                <td>
                  {e.documentRef?.startsWith("http") ? (
                    <a href={e.documentRef} target="_blank" rel="noreferrer">
                      {e.documentTitle}
                    </a>
                  ) : (
                    e.documentTitle
                  )}
                  <div className="muted">
                    {e.documentOutlet} · {e.documentPublished}
                  </div>
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={5} className="muted">
                No quedan hechos por revisar.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

type MergePair = {
  a: { id: number; name: string; type: string };
  b: { id: number; name: string; type: string };
  shared: string;
};

function MergesQueue({ me }: { me: Me | null }) {
  const [pairs, setPairs] = useState<MergePair[]>([]);
  const [note, setNote] = useState("");
  const canMerge = hasRole(me, "supervisor");
  const load = useCallback(() => {
    apiGet<{ pairs: MergePair[] }>("/api/v1/review/merges")
      .then((d) => setPairs(d.pairs))
      .catch(() => setPairs([]));
  }, []);
  useEffect(load, [load]);

  const merge = (mergedId: number, survivorId: number) => {
    if (
      !window.confirm(
        "La fusión es irreversible: sus aristas, alias y atributos pasan al nodo que queda. ¿Continuar?",
      )
    ) {
      return;
    }
    apiSend("/api/v1/review/merges", "POST", { mergedId, survivorId })
      .then(() => {
        setNote("Fusión hecha.");
        load();
      })
      .catch((e: Error) => setNote(e.message));
  };

  return (
    <section aria-label="Fusiones">
      {!canMerge && (
        <p className="muted">
          Sólo un supervisor fusiona nodos. La fusión no se puede deshacer.
        </p>
      )}
      {note && <output className="batch-result">{note}</output>}
      <table>
        <thead>
          <tr>
            <th scope="col">Nodo</th>
            <th scope="col">Parece duplicado de</th>
            <th scope="col">Coinciden en</th>
            <th scope="col">
              <span className="visually-hidden">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {pairs.map((p) => (
            <tr key={`${p.a.id}:${p.b.id}`}>
              <td>
                {p.a.name}
                <div className="muted">{typeName(p.a.type)}</div>
              </td>
              <td>
                {p.b.name}
                <div className="muted">{typeName(p.b.type)}</div>
              </td>
              <td className="muted">{p.shared}</td>
              <td className="row-actions">
                {canMerge && (
                  <>
                    <button type="button" onClick={() => merge(p.b.id, p.a.id)}>
                      Queda «{p.a.name}»
                    </button>
                    <button type="button" onClick={() => merge(p.a.id, p.b.id)}>
                      Queda «{p.b.name}»
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
          {pairs.length === 0 && (
            <tr>
              <td colSpan={4} className="muted">
                No hay duplicados evidentes.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

type ReviewDoc = {
  id: number;
  ref: string;
  title: string;
  outlet: string | null;
  published: string | null;
  restricted: boolean;
  domain: string;
  mentions: number;
  mentionsPending: number;
  claims: number;
  claimsPending: number;
  evidence: number;
};

function DocumentsQueue({
  me,
  catalogs,
}: {
  me: Me | null;
  catalogs: Catalogs;
}) {
  const [rows, setRows] = useState<ReviewDoc[]>([]);
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");
  const [domain, setDomain] = useState("crimen-organizado");
  const canWrite = hasRole(me, "analyst");
  const canSuper = hasRole(me, "supervisor");

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (pending) params.set("pending", "1");
    params.set("page", String(page));
    apiGet<{ documents: ReviewDoc[] }>(`/api/v1/review/documents?${params}`)
      .then((d) => setRows(d.documents))
      .catch(() => setRows([]));
  }, [q, pending, page]);
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const del = (id: number) => {
    if (!window.confirm("Se borran sus menciones y afirmaciones. ¿Continuar?"))
      return;
    apiSend(`/api/v1/review/documents/${id}`, "DELETE")
      .then(() => {
        setNote("Documento borrado.");
        load();
      })
      .catch((e: Error) => setNote(e.message));
  };

  const upload = (file: File | null) => {
    if (!file) return;
    file.text().then((text) =>
      apiUpload<{
        added: number;
        skipped: number;
        errors: { row: number; message: string }[];
      }>(`/api/v1/review/documents/closed?domain=${domain}`, text, "text/csv")
        .then((r) => {
          setNote(
            `${r.added} nuevos, ${r.skipped} ya estaban` +
              (r.errors.length
                ? `, ${r.errors.length} filas con problema`
                : ""),
          );
          load();
        })
        .catch((e: Error) => setNote(e.message)),
    );
  };

  return (
    <section aria-label="Documentos">
      {canWrite && (
        <div className="upload-bar">
          <label>
            Subir CSV cerrado (titulo, texto, fecha, fuente)
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => upload(e.target.files?.[0] ?? null)}
            />
          </label>
          <label>
            Dominio
            <select value={domain} onChange={(e) => setDomain(e.target.value)}>
              {[...new Set(catalogs.node_types.map((t) => t.domain))].map(
                (d) => (
                  <option key={d} value={d}>
                    {domainName(d)}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
      )}
      <div className="filter-bar">
        <label>
          Título
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setPage(0);
              setQ(e.target.value);
            }}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => {
              setPage(0);
              setPending(e.target.checked);
            }}
          />
          Con propuestas pendientes
        </label>
      </div>
      {note && <output className="batch-result">{note}</output>}
      <QueuePages page={page} count={rows.length} onPage={setPage} />
      <table>
        <thead>
          <tr>
            <th scope="col">Título</th>
            <th scope="col">Medio</th>
            <th scope="col">Fecha</th>
            <th scope="col">Menciones</th>
            <th scope="col">Afirmaciones</th>
            <th scope="col">
              <span className="visually-hidden">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td>
                {d.title}
                {d.restricted && <span className="chip">Cerrado</span>}
              </td>
              <td>{d.outlet}</td>
              <td>{d.published}</td>
              <td className="num">
                {d.mentions}
                {d.mentionsPending > 0 && (
                  <span className="chip">{d.mentionsPending} pend.</span>
                )}
              </td>
              <td className="num">
                {d.claims}
                {d.claimsPending > 0 && (
                  <span className="chip">{d.claimsPending} pend.</span>
                )}
              </td>
              <td>
                {canWrite && (d.evidence === 0 || canSuper) && (
                  <button type="button" onClick={() => del(d.id)}>
                    Borrar
                  </button>
                )}
                {canWrite && d.evidence > 0 && !canSuper && (
                  <span className="muted" title="Tiene evidencia confirmada">
                    Lo borra un supervisor
                  </span>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                Ningún documento coincide.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

const QUEUES = [
  ["mentions", "Menciones"],
  ["claims", "Afirmaciones"],
  ["evidence", "Hechos sin revisar"],
  ["merges", "Fusiones"],
  ["documents", "Documentos"],
] as const;

export function RevisionPage({ me }: { me: Me | null }) {
  const [tab, setTab] = useState<string>("mentions");
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  useEffect(() => {
    apiGet<Catalogs>("/api/v1/catalogs")
      .then(setCatalogs)
      .catch(() => {});
  }, []);
  useEffect(() => {
    apiGet<Record<string, number>>("/api/v1/review/summary")
      .then(setSummary)
      .catch(() => {});
  }, [tab]);

  if (!catalogs) return <p>Cargando…</p>;
  return (
    <div className="page">
      <nav className="tabs" aria-label="Colas de revisión">
        {QUEUES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={tab === key ? "tab active" : "tab"}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
            {summary[key] !== undefined && summary[key]! > 0 && (
              <span className="chip">{summary[key]}</span>
            )}
          </button>
        ))}
      </nav>
      {tab === "mentions" && <MentionsQueue me={me} catalogs={catalogs} />}
      {tab === "claims" && <ClaimsQueue me={me} />}
      {tab === "evidence" && <EvidenceQueue me={me} catalogs={catalogs} />}
      {tab === "merges" && <MergesQueue me={me} />}
      {tab === "documents" && <DocumentsQueue me={me} catalogs={catalogs} />}
    </div>
  );
}
