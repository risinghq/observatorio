import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  apiGet,
  apiSend,
  confidenceName,
  domainName,
  EDGE_TYPE_NAMES,
  hasRole,
  typeName,
} from "../api.ts";
import type { Session } from "../auth/session.ts";
import { Users } from "../auth/Users.tsx";

type NodeType = {
  domain: string;
  code: string;
  parent: string | null;
  colour: string;
};
type EdgeType = {
  domain: string;
  code: string;
  sourceTypes: string[];
  targetTypes: string[];
  definition: string;
};
type Level = {
  domain: string;
  code: string;
  rank: number;
  criterion: string;
  lineStyle: string;
};
type Catalogs = {
  node_types: NodeType[];
  edge_types: EdgeType[];
  confidence_levels: Level[];
};

type Source = {
  id: number;
  outlet: string;
  url: string;
  backfill: boolean;
  active: boolean;
  documents: number;
  latest: string | null;
};

type Tab = "catalogos" | "fuentes" | "usuarios";

export function GestionPage({ session }: { session: Session }) {
  const [tab, setTab] = useState<Tab>("catalogos");
  const tabs: [Tab, string][] = [
    ["catalogos", "Catálogos"],
    ["fuentes", "Fuentes"],
  ];
  // Local mode has one built-in admin and no accounts to manage.
  if (session.mode === "cloud" && session.user.role === "admin") {
    tabs.push(["usuarios", "Personas"]);
  }
  return (
    <div className="page">
      <nav className="tabs" aria-label="Secciones de gestión">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={tab === key ? "tab active" : "tab"}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "catalogos" && <CatalogsTab />}
      {tab === "fuentes" && (
        <SourcesTab canEdit={hasRole(session.user, "admin")} />
      )}
      {tab === "usuarios" && <Users me={session.user} />}
    </div>
  );
}

function CatalogsTab() {
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [domain, setDomain] = useState("");

  useEffect(() => {
    apiGet<Catalogs>("/api/v1/catalogs")
      .then((c) => {
        setCatalogs(c);
        setDomain(c.node_types[0]?.domain ?? "");
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p className="error">No se pudo leer los catálogos.</p>;
  if (!catalogs) return <p className="empty">Cargando…</p>;

  const domains = [...new Set(catalogs.node_types.map((t) => t.domain))];
  if (domains.length === 0) {
    return (
      <p className="empty">
        No hay catálogos cargados. Se cargan al publicar la aplicación.
      </p>
    );
  }
  const types = catalogs.node_types.filter((t) => t.domain === domain);
  const colour = new Map(types.map((t) => [t.code, t.colour]));
  const relations = catalogs.edge_types.filter((t) => t.domain === domain);
  const levels = catalogs.confidence_levels.filter((l) => l.domain === domain);
  const typeList = (codes: string[]) => codes.map(typeName).join(" o ");

  return (
    <>
      <div className="filter-bar">
        <label>
          Dominio
          <select value={domain} onChange={(e) => setDomain(e.target.value)}>
            {domains.map((d) => (
              <option key={d} value={d}>
                {domainName(d)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted catalog-note">
        Los catálogos se cambian en el repositorio, con una revisión del equipo.
        Esta página muestra los que están publicados.
      </p>

      <h2>Tipos de nodo</h2>
      <table>
        <thead>
          <tr>
            <th>Tipo</th>
            <th>Es un tipo de</th>
          </tr>
        </thead>
        <tbody>
          {types.map((t) => (
            <tr key={t.code}>
              <td>
                <span
                  className="type-chip"
                  style={{ background: colour.get(t.code) }}
                >
                  {typeName(t.code)}
                </span>
              </td>
              <td>{t.parent ? typeName(t.parent) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Relaciones</h2>
      <table>
        <thead>
          <tr>
            <th>Relación</th>
            <th>Une</th>
            <th>Significa</th>
          </tr>
        </thead>
        <tbody>
          {relations.map((r) => (
            <tr key={r.code}>
              <td>{EDGE_TYPE_NAMES[r.code] ?? r.code}</td>
              <td>
                {typeList(r.sourceTypes)} → {typeList(r.targetTypes)}
              </td>
              <td>{r.definition}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Niveles de confianza</h2>
      <table>
        <thead>
          <tr>
            <th>Nivel</th>
            <th>Se usa cuando hay</th>
            <th>En la red</th>
          </tr>
        </thead>
        <tbody>
          {levels.map((l) => (
            <tr key={l.code}>
              <td>{confidenceName(l.code)}</td>
              <td>{l.criterion}</td>
              <td>
                <LineSample style={l.lineStyle} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const DASHES: Record<string, string | undefined> = {
  solid: undefined,
  dashed: "6 4",
  dotted: "1 4",
};

const LINE_NAMES: Record<string, string> = {
  solid: "Línea continua",
  dashed: "Línea discontinua",
  dotted: "Línea punteada",
};

function LineSample({ style }: { style: string }) {
  return (
    <svg
      width="48"
      height="8"
      role="img"
      aria-label={LINE_NAMES[style] ?? style}
    >
      <line
        x1="0"
        y1="4"
        x2="48"
        y2="4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={DASHES[style]}
      />
    </svg>
  );
}

function SourcesTab({ canEdit }: { canEdit: boolean }) {
  const [rows, setRows] = useState<Source[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<{ sources: Source[] }>("/api/v1/sources")
      .then((r) => setRows(r.sources))
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(load, [load]);

  const setActive = (s: Source, active: boolean) => {
    setError(null);
    apiSend(`/api/v1/sources/${s.id}`, "PATCH", { active })
      .then(load)
      .catch((err: Error) => setError(err.message));
  };

  return (
    <>
      {canEdit && <AddSource onAdded={load} />}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      {!rows ? (
        <p className="empty">Cargando…</p>
      ) : rows.length === 0 ? (
        <p className="empty">
          Todavía no hay fuentes. Agrega el feed de un medio para empezar.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Medio</th>
              <th>Se lee</th>
              <th>Notas del medio</th>
              <th>Última nota</th>
              <th>Estado</th>
              {canEdit && (
                <th>
                  <span className="visually-hidden">Acciones</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className={s.active ? undefined : "paused"}>
                <td>
                  <div>{s.outlet}</div>
                  <a className="source-url" href={s.url} rel="noreferrer">
                    {s.url}
                  </a>
                </td>
                <td>
                  {s.backfill ? "Sólo al recuperar archivo" : "En cada lectura"}
                </td>
                <td className="num">{s.documents}</td>
                <td>{s.latest ?? "—"}</td>
                <td>{s.active ? "Activa" : "En pausa"}</td>
                {canEdit && (
                  <td className="row-actions">
                    <button
                      type="button"
                      onClick={() => setActive(s, !s.active)}
                    >
                      {s.active ? "Pausar" : "Reanudar"}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function AddSource({ onAdded }: { onAdded: () => void }) {
  const [outlet, setOutlet] = useState("");
  const [url, setUrl] = useState("");
  const [backfill, setBackfill] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setAdded(null);
    apiSend("/api/v1/sources", "POST", { outlet, url, backfill })
      .then(() => {
        setAdded(outlet.trim());
        setOutlet("");
        setUrl("");
        setBackfill(false);
        onAdded();
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  };

  return (
    <form className="users-invite" onSubmit={submit}>
      <label>
        Medio
        <input
          required
          value={outlet}
          onChange={(e) => setOutlet(e.target.value)}
        />
      </label>
      <label className="grow">
        Dirección del feed
        <input
          type="url"
          required
          placeholder="https://"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={backfill}
          onChange={(e) => setBackfill(e.target.checked)}
        />
        Es un mapa del sitio: leerlo sólo al recuperar archivo
      </label>
      <button type="submit" className="primary" disabled={busy}>
        Agregar fuente
      </button>
      {error && (
        <p className="auth-error users-invite-error" role="alert">
          {error}
        </p>
      )}
      {added && (
        <output className="muted users-invite-error">
          {added} se leerá desde la próxima recolección.
        </output>
      )}
    </form>
  );
}
