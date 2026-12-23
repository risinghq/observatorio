import { useEffect, useRef, useState, type ReactNode } from "react";

import css from "./Menu.module.css";

/** A button that opens a small panel. Escape or a click elsewhere closes it. */
export function Menu({
  label,
  pressed,
  children,
}: {
  label: string;
  /** Marks the button while what its panel sets is in force. */
  pressed?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div ref={box} className={css.menu}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-pressed={pressed}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && (
        <div className={css.panel}>{children(() => setOpen(false))}</div>
      )}
    </div>
  );
}
