import { useContext, useState } from "react";

import type { Act } from "../api.ts";
import { PickButton } from "../desk/PickButton.tsx";
import {
  actTitle,
  formatCount,
  formatDay,
  formatWhen,
  targetName,
} from "../format.ts";
import { dayAgo } from "../period.ts";
import { placeName, PlacesContext } from "../places.ts";
import { isAccused } from "./accusation.ts";
import { CaseBrief } from "./CaseBrief.tsx";
import css from "./CaseRow.module.css";

const NAMES_SHOWN = 2;

/** One case of a list. It opens in place, so checking it keeps the list. */
export function CaseRow({
  act,
  within,
  placed,
  moved,
}: {
  act: Act;
  within?: string;
  /** Says where it was. */
  placed: boolean;
  moved: boolean;
}) {
  const places = useContext(PlacesContext);
  const [open, setOpen] = useState(false);
  const news = moved ? act.moved : null;
  return (
    <article className={open ? `${css.row} ${css.open}` : css.row}>
      <p className={css.when}>
        {news ? dayName(news) : whenText(act)}
        {news && act.dated !== 4 && <span>Ocurrió: {formatWhen(act)}</span>}
        {act.dated === 4 && <span>No dicen cuándo ocurrió</span>}
      </p>
      {placed && (
        <p className={css.place}>
          {act.ubigeo
            ? placeName(places, act.ubigeo, within)
            : "Lugar no indicado"}
        </p>
      )}
      <div className={css.what}>
        <h3>
          <button
            type="button"
            className={css.head}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {actTitle(act)}
          </button>
        </h3>
        <p className={css.summary}>{act.summary}</p>
      </div>
      <p className={css.target}>
        {act.target && (
          <>
            <span className={css.label}>Contra: </span>
            {targetName(act.target)}
          </>
        )}
      </p>
      <Groups act={act} />
      <p className={css.stories}>
        {formatCount(act.stories)}
        <span className={css.label}>
          {act.stories === 1 ? " noticia" : " noticias"}
        </span>
      </p>
      <div className={css.pick}>
        <PickButton act={act} />
      </div>
      {open && (
        <div className={css.more}>
          <CaseBrief act={act} />
        </div>
      )}
    </article>
  );
}

/** Whom the press accuses. A group it only mentions is not accused. */
function Groups({ act: { groups } }: { act: Act }) {
  const accused = groups.filter(isAccused).map((g) => g.name);
  const others = groups.filter((g) => !isAccused(g)).map((g) => g.name);
  return (
    <div className={css.groups}>
      {accused.length > 0 && (
        <p>
          <span className={css.label}>La prensa acusa a: </span>
          {fewNames(accused)}
        </p>
      )}
      {others.length > 0 && (
        <p className={css.mention}>Menciona a {fewNames(others)}</p>
      )}
    </div>
  );
}

/** The open row names them all. */
function fewNames(names: string[]): string {
  if (names.length <= NAMES_SHOWN + 1) return names.join(", ");
  const rest = names.length - NAMES_SHOWN;
  return `${names.slice(0, NAMES_SHOWN).join(", ")} y ${rest} más`;
}

const whenText = (act: Act): string =>
  act.dated === 2 || act.dated === 3 ? formatWhen(act) : dayName(act.date);

function dayName(date: string): string {
  const day = date.slice(0, 10);
  if (day === dayAgo(0)) return "Hoy";
  return day === dayAgo(1) ? "Ayer" : formatDay(day);
}
