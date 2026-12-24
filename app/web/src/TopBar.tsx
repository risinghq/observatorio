import type { ReactNode } from "react";

import { Link } from "./Link.tsx";
import css from "./TopBar.module.css";

/** The bar above every screen. A guest has no home to go back to. */
export function TopBar({
  home = false,
  search,
  children,
}: {
  home?: boolean;
  search?: ReactNode;
  children: ReactNode;
}) {
  return (
    <header className={css.bar}>
      {home ? (
        <Link className={css.brand} to={{ page: "inicio" }}>
          Observatorio
        </Link>
      ) : (
        <span className={css.brand}>Observatorio</span>
      )}
      {search}
      <div className={css.actions}>{children}</div>
    </header>
  );
}
