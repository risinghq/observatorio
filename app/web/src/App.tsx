import { lazy, Suspense, useMemo } from "react";

import { ActPage } from "./acts/ActPage.tsx";
import { hasRole, useApi } from "./api.ts";
import { areaOf, rememberArea, rememberedArea } from "./area.ts";
import { MeContext } from "./auth/me.ts";
import type { Session, User } from "./auth/session.ts";
import { Users } from "./auth/Users.tsx";
import { Brief } from "./brief/Brief.tsx";
import { CoveragePage } from "./coverage/CoveragePage.tsx";
import { DeskContext, useDesk } from "./desk/desk.ts";
import { Explore } from "./explore/Explore.tsx";
import { FollowUpPage } from "./followup/FollowUpPage.tsx";
import { GroupPage } from "./groups/GroupPage.tsx";
import { GroupsPage } from "./groups/GroupsPage.tsx";
import { PatternsPage } from "./patterns/PatternsPage.tsx";
import { PlacesPage } from "./place/PlacesPage.tsx";
import { PlacesContext } from "./places.ts";
import {
  GoContext,
  queryString,
  usePlace,
  withFilters,
  type Place,
} from "./router.ts";
import { Search } from "./search/Search.tsx";
import { AreaPicker } from "./shell/AreaPicker.tsx";
import { MainMenu } from "./shell/MainMenu.tsx";
import { PaperDate } from "./shell/PaperDate.tsx";
import { ReportButton } from "./shell/ReportButton.tsx";
import { Sections } from "./shell/Sections.tsx";
import { StoryPage } from "./stories/StoryPage.tsx";
import { TodayPage } from "./today/TodayPage.tsx";
import { BarActions, TopBar } from "./TopBar.tsx";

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
    asked.page === "usuarios" && !manages
      ? { page: "hoy", query: { place: rememberedArea() } }
      : asked;
  const area = areaOf(place) ?? rememberedArea();

  const { data } = useApi<{ places: { ubigeo: string; name: string }[] }>(
    "/places",
  );
  const places = useMemo(
    () => new Map(data?.places.map((p) => [p.ubigeo, p.name])),
    [data],
  );

  const moveTo = (code: string) => {
    rememberArea(code);
    go(
      areaOf(place) === null
        ? { page: "hoy", query: { place: code } }
        : { page: place.page, query: { ...place.query, place: code } },
    );
  };

  return (
    <GoContext value={go}>
      <PlacesContext value={places}>
        <TopBar home={area}>
          <Sections page={place.page} area={area} />
          <AreaPicker area={area} onPick={moveTo} />
          <BarActions>
            <Search
              // On the lists a choice joins the filters in force.
              onPick={(sets) =>
                go({
                  page: "casos",
                  query:
                    place.page === "casos"
                      ? withFilters({ ...place.query, ver: "" }, sets)
                      : sets,
                })
              }
            />
            <ReportButton picks={desk.picks} />
            <MainMenu
              area={area}
              manages={manages}
              logout={session.login ? logout : undefined}
            />
          </BarActions>
        </TopBar>
        <main>
          <PaperDate />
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
    case "hoy":
      return <TodayPage place={query.place ?? ""} />;
    case "seguimiento":
      return <FollowUpPage query={query} />;
    case "lugares":
      return <PlacesPage query={query} />;
    case "casos":
      return <Explore query={query} />;
    case "informe":
      return <Brief query={query} />;
    case "grupos":
      return id ? (
        <GroupPage key={id} id={id} me={me} />
      ) : (
        <GroupsPage query={query} />
      );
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
