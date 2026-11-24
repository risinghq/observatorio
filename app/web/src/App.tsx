import { lazy, Suspense, useEffect, useState } from "react";

const MapPage = lazy(() => import("./map/MapPage.tsx"));

type NodeType = { code: string; colour: string; domain: string };
type NodeRow = {
  id: number;
  name: string;
  domain: string;
  type: string;
  departamento: string | null;
  ubigeo: string | null;
};

const TYPE_NAMES: Record<string, string> = {
  organization: "Organización",
  person: "Persona",
  company: "Empresa",
  place: "Lugar",
  typology: "Tipología",
  event: "Hecho",
  extorsion: "Extorsión",
  homicidio: "Homicidio",
  incautacion: "Incautación",
  alerta: "Alerta",
  emergencia: "Emergencia",
};

const DOMAIN_NAMES: Record<string, string> = {
  "crimen-organizado": "Crimen organizado",
  "el-nino": "El Niño",
};

function Red() {
  const [rows, setRows] = useState<NodeRow[] | null>(null);
  const [types, setTypes] = useState<NodeType[]>([]);
  const [domain, setDomain] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/catalogs")
      .then((r) => r.json())
      .then((d: any) => setTypes(d.node_types))
      .catch(() => setError("No se pudo cargar el catálogo."));
  }, []);

  useEffect(() => {
    const q = domain ? `?domain=${encodeURIComponent(domain)}` : "";
    fetch(`/api/v1/nodes${q}`)
      .then((r) => r.json())
      .then((d: any) => setRows(d.nodes))
      .catch(() => setError("No se pudieron cargar los nodos."));
  }, [domain]);

  const colour = (t: string, d: string) =>
    types.find((x) => x.code === t && x.domain === d)?.colour ??
    "oklch(0.5 0 0)";

  if (error) return <p className="error">{error}</p>;
  if (!rows) return <p className="empty">Cargando…</p>;

  return (
    <>
      <h1>Red</h1>
      <div className="filters">
        <select
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          aria-label="Dominio"
        >
          <option value="">Todos los dominios</option>
          {Object.entries(DOMAIN_NAMES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {rows.length === 0 ? (
        <p className="empty">Sin nodos todavía.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Tipo</th>
              <th>Dominio</th>
              <th>Departamento</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => (
              <tr key={n.id}>
                <td>{n.name}</td>
                <td>
                  <span
                    className="type-chip"
                    style={{ background: colour(n.type, n.domain) }}
                  >
                    {TYPE_NAMES[n.type] ?? n.type}
                  </span>
                </td>
                <td>{DOMAIN_NAMES[n.domain] ?? n.domain}</td>
                <td>{n.departamento ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Soon({ title }: { title: string }) {
  return (
    <>
      <h1>{title}</h1>
      <p className="empty">Esta sección llega en la siguiente etapa.</p>
    </>
  );
}

const PAGES: Record<string, { title: string; body: () => React.ReactNode }> = {
  revision: { title: "Revisión", body: () => <Soon title="Revisión" /> },
  red: { title: "Red", body: () => <Red /> },
  mapa: {
    title: "Mapa",
    body: () => (
      <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
        <MapPage />
      </Suspense>
    ),
  },
  gestion: { title: "Gestión", body: () => <Soon title="Gestión" /> },
};

export function App() {
  const [page, setPage] = useState("red");
  const current = PAGES[page]!;
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Observatorio</span>
        <nav className="nav" aria-label="Secciones">
          {Object.entries(PAGES).map(([key, p]) => (
            <button
              key={key}
              type="button"
              aria-current={key === page ? "page" : undefined}
              onClick={() => setPage(key)}
            >
              {p.title}
            </button>
          ))}
        </nav>
      </header>
      <main>{current.body()}</main>
    </div>
  );
}
