import { useContext } from "react";

import { useApi, type FollowUp } from "../api.ts";
import { careTitle } from "../followup/FollowUpPage.tsx";
import { Roster, VictimList } from "../followup/Roster.tsx";
import { formatCount, formatDay } from "../format.ts";
import { Link } from "../Link.tsx";
import { DayKey } from "../parts/DayLine.tsx";
import { Heading, Source } from "../parts/Heading.tsx";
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

      <section className={css.part}>
        <header>
          <h2>A quién cuidar primero</h2>
          <DayKey />
        </header>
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
      </section>

      <Fresh place={place} />

      <section className={css.part}>
        <header>
          <h2>A qué hora vigilar</h2>
          <Source of="prensa" />
        </header>
        <WatchTimes />
      </section>

      <div className={css.where}>
        {lima && (
          <section className={css.part}>
            <header>
              <h2>Dónde vigilar el transporte</h2>
              <Source of="prensa" />
            </header>
            <WatchDistricts />
          </section>
        )}
        <section className={css.part}>
          <header>
            <h2>Dónde suben las denuncias de extorsión</h2>
            <Source of="policia" />
          </header>
          <Rising place={place} />
        </section>
      </div>
    </div>
  );
}
