import { lazy, Suspense, useState } from "react";

import type { Session } from "./auth/session.ts";
import { GestionPage } from "./pages/Gestion.tsx";
import { ManualPage } from "./pages/Manual.tsx";
import { RedPage } from "./pages/Red.tsx";
import { RevisionPage } from "./pages/Revision.tsx";
import { VistasPage, type Go } from "./pages/Vistas.tsx";

const MapPage = lazy(() => import("./map/MapPage.tsx"));

const PAGES: Record<string, { title: string }> = {
  vistas: { title: "Vistas" },
  revision: { title: "Revisión" },
  red: { title: "Red" },
  mapa: { title: "Mapa" },
  gestion: { title: "Gestión" },
  manual: { title: "Manual" },
};

// `with` is what a view hands the page it opens: the Red page's domain or the
// Mapa page's modality. A click in the menu opens a page with nothing set.
type Place = { page: string; with?: string };

export function App({
  session,
  logout,
}: {
  session: Session;
  logout: () => void;
}) {
  const [place, setPlace] = useState<Place>({ page: "vistas" });
  const go: Go = (page, value) => setPlace({ page, with: value });
  const me = session.user;
  const { page } = place;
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
              onClick={() => go(key)}
            >
              {p.title}
            </button>
          ))}
        </nav>
        {session.mode === "cloud" && (
          <button type="button" className="signout" onClick={logout}>
            Salir
          </button>
        )}
      </header>
      <main>
        {page === "vistas" && <VistasPage me={me} go={go} />}
        {page === "revision" && <RevisionPage me={me} />}
        {page === "red" && <RedPage me={me} domain={place.with} />}
        {page === "mapa" && (
          <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
            <MapPage initial={place.with} />
          </Suspense>
        )}
        {page === "gestion" && <GestionPage session={session} />}
        {page === "manual" && <ManualPage />}
      </main>
    </div>
  );
}
