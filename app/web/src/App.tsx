import { lazy, Suspense, useState } from "react";

import type { Session } from "./auth/session.ts";
import { Users } from "./auth/Users.tsx";
import { RedPage } from "./pages/Red.tsx";
import { RevisionPage } from "./pages/Revision.tsx";

const MapPage = lazy(() => import("./map/MapPage.tsx"));

function Soon({ title }: { title: string }) {
  return (
    <>
      <h1>{title}</h1>
      <p className="empty">Esta sección llega en la siguiente etapa.</p>
    </>
  );
}

function Gestion({ session }: { session: Session }) {
  if (session.mode === "cloud" && session.user.role === "admin") {
    return <Users me={session.user} />;
  }
  return <Soon title="Gestión" />;
}

const PAGES: Record<string, { title: string }> = {
  revision: { title: "Revisión" },
  red: { title: "Red" },
  mapa: { title: "Mapa" },
  gestion: { title: "Gestión" },
};

export function App({
  session,
  logout,
}: {
  session: Session;
  logout: () => void;
}) {
  const [page, setPage] = useState("revision");
  const me = session.user;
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
        {session.mode === "cloud" && (
          <button type="button" className="signout" onClick={logout}>
            Salir
          </button>
        )}
      </header>
      <main>
        {page === "revision" && <RevisionPage me={me} />}
        {page === "red" && <RedPage me={me} />}
        {page === "mapa" && (
          <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
            <MapPage />
          </Suspense>
        )}
        {page === "gestion" && <Gestion session={session} />}
      </main>
    </div>
  );
}
