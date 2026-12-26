import type { ReactNode } from "react";

import { Link } from "./Link.tsx";
import css from "./TopBar.module.css";

/** The bar above every screen. A guest has no home to go back to. */
export function TopBar({
  home,
  children,
}: {
  /** The area the home page opens on. */
  home?: string;
  children: ReactNode;
}) {
  return (
    <header className={css.bar}>
      {home === undefined ? (
        <span className={css.brand}>Observatorio</span>
      ) : (
        <Link
          className={`${css.brand} ${css.home}`}
          to={{ page: "hoy", query: { place: home } }}
        >
          Observatorio
        </Link>
      )}
      {children}
    </header>
  );
}

/** The controls at the far end of the bar. */
export function BarActions({ children }: { children: ReactNode }) {
  return <div className={css.actions}>{children}</div>;
}
