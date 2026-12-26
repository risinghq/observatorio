import type { ReactNode } from "react";

import css from "./Part.module.css";

/** One question a page answers, with what says where the answer comes from. */
export function Part({
  title,
  aside,
  children,
}: {
  title: string;
  /** Beside the title: a source, a key or a link. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={css.part}>
      <header className={css.head}>
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
