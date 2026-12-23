import { lazy, Suspense } from "react";

import { TopBar } from "../TopBar.tsx";

const MapPage = lazy(() => import("./MapPage.tsx"));

/** /mapa: the map without a session. `?modalidad=` picks the first modality. */
export function PublicMap({ search }: { search: string }) {
  const initial = new URLSearchParams(search).get("modalidad") ?? undefined;
  return (
    <>
      <TopBar>
        <a href="/">Entrar</a>
      </TopBar>
      <main>
        <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
          <MapPage initial={initial} />
        </Suspense>
      </main>
    </>
  );
}
