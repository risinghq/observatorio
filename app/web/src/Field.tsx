import type { ReactNode } from "react";

import css from "./Field.module.css";

/** A control under its label. */
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className={css.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}
