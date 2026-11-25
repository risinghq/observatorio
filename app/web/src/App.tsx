import { lazy, Suspense, useEffect, useState } from "react";

import { apiGet, hasRole } from "./api.ts";
import type { Session } from "./auth/session.ts";
import { GestionPage } from "./pages/Gestion.tsx";
import { ManualPage } from "./pages/Manual.tsx";
import { RedPage, type NetworkTotals } from "./pages/Red.tsx";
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
  const totals = useNetworkTotals();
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
        {totals?.dataAsOf && (
          <span className="data-as-of">
            Datos al {formatDay(totals.dataAsOf)}
          </span>
        )}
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
          <RedPage
            go={go}
            area={place.area}
            node={place.node}
            totals={totals}
          />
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

/** The network's size and newest story, read once per session. */
function useNetworkTotals(): NetworkTotals | null {
  const [totals, setTotals] = useState<NetworkTotals | null>(null);
  useEffect(() => {
    apiGet<NetworkTotals>("/api/v1/network")
      .then(setTotals)
      .catch(() => setTotals(null));
  }, []);
  return totals;
}

const DAY = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatDay(iso: string): string {
  return DAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}
