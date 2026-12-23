import { lazy, Suspense } from "react";

import { TopBar } from "../TopBar.tsx";

const MapPage = lazy(() => import("./MapPage.tsx"));

/** /mapa without a session. `?modalidad=` and `?lugar=` pick what opens. */
export function PublicMap({ search }: { search: string }) {
  const { modalidad, lugar } = Object.fromEntries(new URLSearchParams(search));
  return (
    <>
      <TopBar>
        <a href="/">Entrar</a>
      </TopBar>
      <main>
        <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
          <MapPage initial={modalidad} place={lugar} />
        </Suspense>
      </main>
    </>
  );
}
