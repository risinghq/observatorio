import { useContext } from "react";

import { useApi, type FollowUp } from "../api.ts";
import { careTitle } from "../followup/FollowUpPage.tsx";
import { Roster, VictimList } from "../followup/Roster.tsx";
import { formatCount, formatDay } from "../format.ts";
import { Link } from "../Link.tsx";
import { DayKey } from "../parts/DayLine.tsx";
import { Heading, Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { dayAgo } from "../period.ts";
import { inPlace, placeName, PlacesContext } from "../places.ts";
import { queryString } from "../router.ts";
import { Fresh } from "./Fresh.tsx";
import { Rising } from "./Rising.tsx";
import css from "./TodayPage.module.css";
import { WatchDistricts } from "./WatchDistricts.tsx";
import { WatchTimes } from "./WatchTimes.tsx";

/** The victims shown here. The rest are one tap away, in Seguimiento. */
const FIRST = 6;

/** What a shift starts with: whom to protect, what is new and where to watch. */
export function TodayPage({ place }: { place: string }) {
  const places = useContext(PlacesContext);
  const { data, error } = useApi<FollowUp>(
    `/follow-up${queryString({ place })}`,
  );
  const now = data?.victims.filter(({ care }) => care.state === "ahora");
  const lima = ["1501", "0701"].some(
    (code) => inPlace(code, place) || place.startsWith(code),
  );

  return (
    <div className={css.page}>
      <Heading title={now ? careTitle(now.length) : "Hoy"}>
        <p>
          {place ? placeName(places, place) : "Todo el país"},{" "}
          {formatDay(dayAgo(0))}
        </p>
      </Heading>

      <Part title="A quién cuidar primero" aside={<DayKey />}>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : !data || !now ? (
          <p className="empty">Cargando…</p>
        ) : (
          <>
            {now.length > 0 && (
              <Roster today={data.today}>
                <VictimList victims={now.slice(0, FIRST)} today={data.today} />
              </Roster>
            )}
            <p>
              <Link to={{ page: "seguimiento", query: { place } }}>
                {now.length > FIRST
                  ? `Ver las ${formatCount(now.length)} víctimas en cuidado`
                  : "Ver todas las víctimas del último mes"}
              </Link>
            </p>
          </>
        )}
      </Part>

      <Fresh place={place} />

      <Part title="A qué hora vigilar" aside={<Source of="prensa" />}>
        <WatchTimes />
      </Part>

      <div className={css.where}>
        {lima && (
          <Part
            title="Dónde vigilar el transporte"
            aside={<Source of="prensa" />}
          >
            <WatchDistricts />
          </Part>
        )}
        <Part
          title="Dónde suben las denuncias de extorsión"
          aside={<Source of="policia" />}
        >
          <Rising place={place} />
        </Part>
      </div>
    </div>
  );
}
