import { lazy, Suspense, useMemo } from "react";

import { ActPage } from "./acts/ActPage.tsx";
import { hasRole, useApi } from "./api.ts";
import { MeContext } from "./auth/me.ts";
import type { Session, User } from "./auth/session.ts";
import { Users } from "./auth/Users.tsx";
import { Brief } from "./brief/Brief.tsx";
import { CompaniesPage } from "./companies/CompaniesPage.tsx";
import { CoveragePage } from "./coverage/CoveragePage.tsx";
import { DeskContext, useDesk } from "./desk/desk.ts";
import { News } from "./desk/News.tsx";
import { Explore } from "./explore/Explore.tsx";
import { GroupsPage } from "./groups/GroupsPage.tsx";
import { Link } from "./Link.tsx";
import { Menu } from "./Menu.tsx";
import { NextPage } from "./next/NextPage.tsx";
import { PatternsPage } from "./patterns/PatternsPage.tsx";
import { PlacesContext } from "./places.ts";
import {
  GoContext,
  queryString,
  usePlace,
  withFilters,
  type Place,
} from "./router.ts";
import { RisingPage } from "./rising/RisingPage.tsx";
import { Search } from "./search/Search.tsx";
import { StoryPage } from "./stories/StoryPage.tsx";
import { SummaryPage } from "./summary/SummaryPage.tsx";
import { TopBar } from "./TopBar.tsx";

const MapPage = lazy(() => import("./map/MapPage.tsx"));

export function App({
  session,
  logout,
}: {
  session: Session;
  logout: () => void;
}) {
  const [asked, go] = usePlace();
  const desk = useDesk();
  const me = session.user;
  // Without a login there is one user, so nobody to manage.
  const manages = session.login && hasRole(me, "admin");
  const place: Place =
    asked.page === "usuarios" && !manages ? { page: "inicio" } : asked;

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
        <TopBar
          home
          search={
            <Search
              // On the lists a choice joins the filters in force.
              onPick={(sets) =>
                go({
                  page: "explorar",
                  query:
                    place.page === "explorar"
                      ? withFilters({ ...place.query, ver: "" }, sets)
                      : sets,
                })
              }
            />
          }
        >
          {desk.picks.length > 0 && (
            <Link
              to={{ page: "informe", query: { hechos: desk.picks.join() } }}
            >
              Informe ({desk.picks.length})
            </Link>
          )}
          <Menu label="Menú">
            {(close) => (
              <>
                <Link to={{ page: "inicio" }} onFollow={close}>
                  Novedades
                </Link>
                <Link to={{ page: "explorar" }} onFollow={close}>
                  Todos los hechos
                </Link>
                <Link to={{ page: "resumen" }} onFollow={close}>
                  Resumen semanal de extorsión
                </Link>
                <Link to={{ page: "grupos" }} onFollow={close}>
                  Grupos nuevos y en crecimiento
                </Link>
                <Link to={{ page: "empresas" }} onFollow={close}>
                  Empresas de transporte atacadas
                </Link>
                <Link
                  to={{ page: "victimas", query: { days: "365" } }}
                  onFollow={close}
                >
                  Víctimas y horas
                </Link>
                <Link to={{ page: "alzas" }} onFollow={close}>
                  Distritos donde sube la extorsión
                </Link>
                <Link to={{ page: "donde" }} onFollow={close}>
                  Dónde puede repetirse
                </Link>
                <Link to={{ page: "mapa" }} onFollow={close}>
                  Denuncias oficiales
                </Link>
                <Link to={{ page: "cobertura" }} onFollow={close}>
                  Cobertura de la prensa
                </Link>
                {manages && (
                  <Link to={{ page: "usuarios" }} onFollow={close}>
                    Usuarios
                  </Link>
                )}
                {session.login && (
                  <button type="button" onClick={logout}>
                    Salir
                  </button>
                )}
              </>
            )}
          </Menu>
        </TopBar>
        <main>
          {desk.error && (
            <p className="error" role="alert">
              {desk.error}
            </p>
          )}
          <MeContext value={me}>
            <DeskContext value={desk}>
              <Screen place={place} me={me} />
            </DeskContext>
          </MeContext>
        </main>
      </PlacesContext>
    </GoContext>
  );
}

function Screen({ place, me }: { place: Place; me: User }) {
  const { page, id, query = {} } = place;
  switch (page) {
    case "inicio":
      return <News />;
    case "explorar":
      return <Explore query={query} me={me} />;
    case "informe":
      return <Brief query={query} />;
    case "resumen":
      return <SummaryPage query={query} />;
    case "grupos":
      return <GroupsPage query={query} />;
    case "empresas":
      return <CompaniesPage query={query} />;
    case "alzas":
      return <RisingPage query={query} />;
    case "donde":
      return <NextPage query={query} />;
    case "victimas":
      return <PatternsPage query={query} />;
    case "cobertura":
      return <CoveragePage place={query.place} />;
    case "hechos":
      return <ActPage id={id!} />;
    case "noticias":
      return <StoryPage id={id!} />;
    case "mapa":
      return (
        <Suspense fallback={<p className="empty">Cargando mapa…</p>}>
          <MapPage
            key={queryString(query)}
            initial={query.modalidad}
            place={query.lugar}
          />
        </Suspense>
      );
    case "usuarios":
      return <Users me={me} />;
  }
}
