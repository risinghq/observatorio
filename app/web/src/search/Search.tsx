/* eslint-disable jsx-a11y/prefer-tag-over-role -- a native select or datalist
   cannot show what kind of thing each option is, or pick the best one. */
import { useContext, useId, useState, type KeyboardEvent } from "react";

import { useApi, type Group } from "../api.ts";
import { PlacesContext } from "../places.ts";
import type { Query } from "../router.ts";
import css from "./Search.module.css";
import { suggest } from "./suggest.ts";

/** One box for every question: a group, a place, a crime or any words. */
export function Search({ onPick }: { onPick: (sets: Query) => void }) {
  const id = useId();
  const places = useContext(PlacesContext);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  /** The option the arrows chose, or null for the best one. */
  const [moved, setMoved] = useState<number | null>(null);
  const { data } = useApi<{ groups: Group[] }>(asked ? "/groups" : null);

  const { options, best } = suggest(text, data?.groups ?? [], places);
  const active = Math.min(moved ?? best, options.length - 1);
  const shown = open && options.length > 0;

  const pick = (at: number) => {
    const option = options[at];
    if (!option) return;
    onPick(option.sets);
    setText("");
    setMoved(null);
    setOpen(false);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    if (!shown || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    const step = e.key === "ArrowDown" ? 1 : -1;
    setMoved((active + step + options.length) % options.length);
  };

  return (
    <search className={css.search}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          pick(active);
        }}
      >
        <input
          type="search"
          className={css.input}
          role="combobox"
          aria-label="Buscar un grupo, un lugar, un delito o una palabra"
          aria-expanded={shown}
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={shown ? `${id}-${active}` : undefined}
          placeholder="Grupo, lugar, delito o palabra"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onFocus={() => {
            setAsked(true);
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={keys}
          onChange={(e) => {
            setText(e.target.value);
            setMoved(null);
            setOpen(true);
          }}
        />
      </form>
      <div id={id} role="listbox" className={css.options} hidden={!shown}>
        {options.map((o, at) => (
          <button
            key={o.key}
            id={`${id}-${at}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={at === active}
            className={css.option}
            // The box keeps the focus, so the list is still there for the click.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(at)}
          >
            <span>{o.label}</span>
            <span className={css.kind}>{o.kind}</span>
          </button>
        ))}
      </div>
    </search>
  );
}
