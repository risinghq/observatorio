import { lazy, Suspense, useMemo } from "react";

import { hasRole, useApi, type Status } from "./api.ts";
import { ActPage } from "./acts/ActPage.tsx";
import { ActsPage } from "./acts/ActsPage.tsx";
import type { Role, Session, User } from "./auth/session.ts";
import { Users } from "./auth/Users.tsx";
import { formatCount, formatDay } from "./format.ts";
import { GroupPage } from "./groups/GroupPage.tsx";
import { GroupsPage } from "./groups/GroupsPage.tsx";
import { Link } from "./Link.tsx";
import { PlacesContext } from "./places.ts";
import { GoContext, usePlace, type Page, type Place } from "./router.ts";
import { SearchPage } from "./stories/SearchPage.tsx";
import { StoryPage } from "./stories/StoryPage.tsx";

const MapPage = lazy(() => import("./map/MapPage.tsx"));

const NAV: { page: Page; title: string; role: Role }[] = [
  { page: "grupos", title: "Grupos", role: "reader" },
  { page: "hechos", title: "Hechos", role: "reader" },
  { page: "buscar", title: "Buscar", role: "reader" },
  { page: "mapa", title: "Denuncias", role: "reader" },
  { page: "usuarios", title: "Usuarios", role: "admin" },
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
  // Without a login there is one user, so nobody to manage.
  const nav = NAV.filter(
    (n) => hasRole(me, n.role) && (n.page !== "usuarios" || session.login),
  );
  const allowed =
    asked.page === "noticias" || nav.some((n) => n.page === asked.page);
  const place: Place = allowed ? asked : { page: "grupos" };
  const tab = place.page === "noticias" ? "buscar" : place.page;

  const { data } = useApi<{ places: { ubigeo: string; name: string }[] }>(
    "/places",
  );
  const places = useMemo(
    () => new Map(data?.places.map((p) => [p.ubigeo, p.name])),
    [data],
  );

  return (
    <GoContext value={go}>
      <PlacesContext value={places}>
        <header className="topbar">
          <Link className="brand" to={{ page: "grupos" }}>
            Observatorio
          </Link>
          <nav className="nav" aria-label="Secciones">
            {nav.map((n) => (
              <Link key={n.page} to={{ page: n.page }} current={n.page === tab}>
                {n.title}
              </Link>
            ))}
          </nav>
          <Coverage />
          {session.login && (
            <button type="button" className="signout" onClick={logout}>
              Salir
            </button>
          )}
        </header>
        <main>
          <Screen place={place} me={me} />
        </main>
      </PlacesContext>
    </GoContext>
  );
}

function Screen({ place, me }: { place: Place; me: User }) {
  const { page, id, query = {} } = place;
  switch (page) {
    case "grupos":
      return id ? (
        <GroupPage key={id} id={id} me={me} />
      ) : (
        <GroupsPage query={query} />
      );
    case "hechos":
      return id ? <ActPage id={id} /> : <ActsPage query={query} />;
    case "noticias":
      return <StoryPage id={id!} />;
    case "buscar":
      return <SearchPage query={query} />;
    case "mapa":
      return (
        <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
          <MapPage key={query.modalidad} initial={query.modalidad} />
        </Suspense>
      );
    case "usuarios":
      return <Users me={me} />;
  }
}

/** How far the news reaches, so nobody reads a gap as calm. */
function Coverage() {
  const { data } = useApi<Status>("/status");
  if (!data?.latest) return null;
  return (
    <p className="coverage">
      Noticias hasta el {formatDay(data.latest)}
      {data.waiting > 0 && ` · ${formatCount(data.waiting)} por analizar`}
    </p>
  );
}
