import { lazy, Suspense, useEffect, useState } from "react";

const MapPage = lazy(() => import("./map/MapPage.tsx"));

import { apiGet, type Me } from "./api.ts";
import { RedPage } from "./pages/Red.tsx";
import { RevisionPage } from "./pages/Revision.tsx";

function Soon({ title }: { title: string }) {
  return (
    <>
      <h1>{title}</h1>
      <p className="empty">Esta sección llega en la siguiente etapa.</p>
    </>
  );
}

const PAGES: Record<string, { title: string }> = {
  revision: { title: "Revisión" },
  red: { title: "Red" },
  mapa: { title: "Mapa" },
  gestion: { title: "Gestión" },
};

export function App() {
  const [page, setPage] = useState("revision");
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    apiGet<{ user: Me }>("/api/v1/me")
      .then(({ user }) => setMe(user))
      .catch(() => {});
  }, []);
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
      <main>
        {page === "revision" && <RevisionPage me={me} />}
        {page === "red" && <RedPage me={me} />}
        {page === "mapa" && (
          <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
            <MapPage />
          </Suspense>
        )}
        {page === "gestion" && <Soon title="Gestión" />}
      </main>
    </div>
  );
}
