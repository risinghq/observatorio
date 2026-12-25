import type { ReactNode } from "react";

import css from "./Section.module.css";

/** One finding of the page, with what its counts leave out. */
export function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <section className={css.section}>
      <h2>{title}</h2>
      {children}
      <p className="muted">{note}</p>
    </section>
  );
}
