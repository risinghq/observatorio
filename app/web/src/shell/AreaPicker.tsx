import { useContext, useState } from "react";

import { LIMA_AND_CALLAO } from "../area.ts";
import { fold } from "../format.ts";
import { Menu } from "../Menu.tsx";
import { placeName, PlacesContext, type Places } from "../places.ts";
import css from "./AreaPicker.module.css";

const MOST = 8;

/** The area every section opens on, and the way to change it. */
export function AreaPicker({
  area,
  onPick,
}: {
  area: string;
  onPick: (area: string) => void;
}) {
  const places = useContext(PlacesContext);
  return (
    <Menu
      plain
      align="start"
      label={
        <span className={css.area}>
          <span className="visually-hidden">Lugar: </span>
          {nameOf(places, area)}
        </span>
      }
    >
      {(close) => (
        <Choices
          area={area}
          onPick={(code) => {
            onPick(code);
            close();
          }}
        />
      )}
    </Menu>
  );
}

function Choices({
  area,
  onPick,
}: {
  area: string;
  onPick: (area: string) => void;
}) {
  const places = useContext(PlacesContext);
  const [text, setText] = useState("");
  const codes = text.trim() ? found(places, text) : usual(places);

  return (
    <div className={css.choices}>
      <input
        type="search"
        aria-label="Buscar un distrito, una provincia o un departamento"
        placeholder="Distrito, provincia o departamento"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim() && codes[0]) onPick(codes[0]);
        }}
      />
      <ul>
        {codes.map((code) => (
          <li key={code}>
            <button
              type="button"
              aria-pressed={code === area}
              onClick={() => onPick(code)}
            >
              {nameOf(places, code)}
            </button>
          </li>
        ))}
      </ul>
      {codes.length === 0 && (
        <output>Ningún lugar se llama así. Revisa el nombre.</output>
      )}
    </div>
  );
}

const nameOf = (places: Places, area: string): string =>
  area ? placeName(places, area) : "Todo el Perú";

/** Lima with Callao, the country and each department. */
function usual(places: Places): string[] {
  const departments = [...places.keys()].filter((code) => code.length === 2);
  return [LIMA_AND_CALLAO, "", ...departments];
}

/** The places whose name starts with the text, then those that hold it. */
function found(places: Places, text: string): string[] {
  const asked = fold(text.trim());
  const held = [...places]
    .map(([code, name]) => ({ code, at: fold(name).indexOf(asked) }))
    .filter(({ at }) => at >= 0);
  return held
    .sort((a, b) => a.at - b.at || a.code.length - b.code.length)
    .slice(0, MOST)
    .map(({ code }) => code);
}
