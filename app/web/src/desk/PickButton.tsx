import { useContext } from "react";

import type { Act } from "../api.ts";
import { DeskContext } from "./desk.ts";
import css from "./PickButton.module.css";

/** Puts one act in the brief the user is making, or takes it out. */
export function PickButton({ act }: { act: Pick<Act, "id" | "summary"> }) {
  const { ready, picks, togglePick } = useContext(DeskContext);
  if (!ready) return null;
  const picked = picks.includes(act.id);
  return (
    <button
      type="button"
      className={css.pick}
      aria-pressed={picked}
      aria-label={`Informe: ${act.summary}`}
      title={picked ? "Quitar del informe" : "Añadir al informe"}
      onClick={() => togglePick(act.id)}
    >
      {picked ? "✓" : "+"} Informe
    </button>
  );
}
