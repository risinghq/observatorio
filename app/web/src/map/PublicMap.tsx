import { lazy, Suspense } from "react";

const MapPage = lazy(() => import("./MapPage.tsx"));

/** /mapa: the map without a session. `?modalidad=` picks the first modality. */
export function PublicMap({ search }: { search: string }) {
  const initial = new URLSearchParams(search).get("modalidad") ?? undefined;
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Observatorio</span>
        <nav className="nav" aria-label="Secciones">
          <a className="signout" href="/">
            Entrar
          </a>
        </nav>
      </header>
      <main>
        <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
          <MapPage initial={initial} />
        </Suspense>
      </main>
    </div>
  );
}
