import css from "./Failed.module.css";

/** What did not load, with the way to ask for it again. */
export function Failed({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div role="alert" className={css.failed}>
      <p className="error">{error}</p>
      <button type="button" onClick={retry}>
        Cargar otra vez
      </button>
    </div>
  );
}
