import type { ReactNode } from "react";

import { Source } from "../parts/Heading.tsx";
import css from "./Part.module.css";

/** One question about the group and its answer. Every figure is the press's. */
export function Part({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={css.part}>
      <header>
        <h2>{title}</h2>
        <Source of="prensa" />
      </header>
      {children}
    </section>
  );
}
