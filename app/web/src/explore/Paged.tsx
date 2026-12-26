import type { ReactNode } from "react";

import type { usePages } from "../api.ts";
import css from "./Paged.module.css";

/** A list read a page at a time: what it says while empty, late or refused. */
export function Paged({
  list: { pages, error, loading, more },
  full,
  empty,
  children,
}: {
  list: ReturnType<typeof usePages>;
  /** Whether the last page came full, so another may follow. */
  full: boolean;
  /** Shown instead of the list when it has nothing. */
  empty: ReactNode;
  children: ReactNode;
}) {
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!pages.length) return <p className="empty">Cargando…</p>;
  if (empty) return <div className={`empty ${css.none}`}>{empty}</div>;
  return (
    <div className={css.list} aria-busy={loading}>
      {children}
      {full && (
        <button
          type="button"
          className={css.more}
          disabled={loading}
          onClick={more}
        >
          Mostrar más
        </button>
      )}
    </div>
  );
}
