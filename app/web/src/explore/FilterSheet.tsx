import { useEffect, useRef, type ReactNode } from "react";

import css from "./FilterSheet.module.css";

/** The filters over the whole of a phone. It stays while several are picked. */
export function FilterSheet({
  done,
  onClose,
  children,
}: {
  /** What the list holds with the filters picked so far. */
  done: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={css.sheet}
      aria-label="Filtros"
      onClose={onClose}
    >
      <header className={css.head}>
        <h2>Filtros</h2>
        <button type="button" onClick={close}>
          Cerrar
        </button>
      </header>
      <div className={css.body}>{children}</div>
      <footer className={css.foot}>
        <button type="button" className="primary" onClick={close}>
          {done}
        </button>
      </footer>
    </dialog>
  );
}
