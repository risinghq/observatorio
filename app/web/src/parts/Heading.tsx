import type { ReactNode } from "react";

import css from "./Heading.module.css";

/** What a page found, said large, and what it takes to read the rest. */
export function Heading({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={css.heading}>
      <h1>{title}</h1>
      {children}
    </header>
  );
}

/** How a figure is made, for whoever has to defend it. */
export function Method({ children }: { children: ReactNode }) {
  return (
    <details className={css.method}>
      <summary>Cómo se calcula</summary>
      {children}
    </details>
  );
}

/** Whether a figure comes from the news or from the police. */
export function Source({ of }: { of: "prensa" | "policia" }) {
  return (
    <span className={css.source} data-of={of}>
      {of === "prensa" ? "Noticias" : "Denuncias a la Policía"}
    </span>
  );
}
