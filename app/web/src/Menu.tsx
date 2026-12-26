import { useEffect, useRef, useState, type ReactNode } from "react";

import css from "./Menu.module.css";

/** A button that opens a small panel. Escape or a click elsewhere closes it. */
export function Menu({
  label,
  pressed,
  align = "end",
  plain = false,
  children,
}: {
  label: ReactNode;
  /** Marks the button while what its panel sets is in force. */
  pressed?: boolean;
  /** The edge the panel shares with its button. */
  align?: "start" | "end";
  /** Text with an arrow, for a bar whose controls carry no frame. */
  plain?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const opener = button.current;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
      // What had the focus left with the panel, so the button takes it.
      if (document.activeElement === document.body) opener?.focus();
    };
  }, [open]);

  return (
    <div ref={box} className={css.menu}>
      <button
        ref={button}
        type="button"
        className={plain ? css.plain : undefined}
        aria-expanded={open}
        aria-pressed={pressed}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && (
        <div className={css.panel} data-align={align}>
          {children(close)}
        </div>
      )}
    </div>
  );
}
