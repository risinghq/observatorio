import { lazy, Suspense } from "react";

import { hasRole } from "./api.ts";
import type { Session } from "./auth/session.ts";
import { GestionPage } from "./pages/Gestion.tsx";
import { ManualPage } from "./pages/Manual.tsx";
import { RedPage } from "./pages/Red.tsx";
import { RevisionPage } from "./pages/Revision.tsx";
import { VistasPage } from "./pages/Vistas.tsx";
import { usePlace, type Place } from "./router.ts";

const MapPage = lazy(() => import("./map/MapPage.tsx"));

// A reader reads; the review queues, the manual for reviewers and the
// catalog settings are work for the roles that can act on them.
const PAGES: { page: Place["page"]; title: string; role: string }[] = [
  { page: "vistas", title: "Vistas", role: "reader" },
  { page: "red", title: "Red", role: "reader" },
  { page: "mapa", title: "Mapa", role: "reader" },
  { page: "revision", title: "Revisión", role: "analyst" },
  { page: "manual", title: "Manual", role: "analyst" },
  { page: "gestion", title: "Gestión", role: "admin" },
];

export function App({
  session,
  logout,
}: {
  session: Session;
  logout: () => void;
}) {
  const [asked, go] = usePlace();
  const me = session.user;
  const pages = PAGES.filter((p) => hasRole(me, p.role));
  const place: Place = pages.some((p) => p.page === asked.page)
    ? asked
    : { page: "vistas" };
  return (
    <div className="app">
      <header className="topbar">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            go({ page: "vistas" });
          }}
        >
          Observatorio
        </a>
        <nav className="nav" aria-label="Secciones">
          {pages.map((p) => (
            <button
              key={p.page}
              type="button"
              aria-current={p.page === place.page ? "page" : undefined}
              onClick={() => go({ page: p.page } as Place)}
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
        {place.page === "vistas" && (
          <VistasPage me={me} go={go} domain={place.domain} code={place.code} />
        )}
        {place.page === "red" && (
          <RedPage go={go} area={place.area} node={place.node} />
        )}
        {place.page === "mapa" && (
          <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
            <MapPage key={place.modalidad} initial={place.modalidad} />
          </Suspense>
        )}
        {place.page === "revision" && <RevisionPage me={me} />}
        {place.page === "gestion" && <GestionPage session={session} />}
        {place.page === "manual" && <ManualPage />}
      </main>
    </div>
  );
}
