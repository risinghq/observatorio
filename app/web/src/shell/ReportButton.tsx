import { Link } from "../Link.tsx";
import { Menu } from "../Menu.tsx";

/** Prints what is on screen, or opens the report of the chosen acts. */
export function ReportButton({ picks }: { picks: number[] }) {
  if (picks.length === 0)
    return (
      <button type="button" onClick={() => window.print()}>
        Informe
      </button>
    );
  return (
    <Menu label={`Informe (${picks.length})`}>
      {(close) => (
        <>
          <Link
            to={{ page: "informe", query: { hechos: picks.join() } }}
            onFollow={close}
          >
            {picks.length === 1
              ? "Informe con el caso elegido"
              : `Informe con los ${picks.length} casos elegidos`}
          </Link>
          <button
            type="button"
            onClick={() => {
              close();
              // The panel leaves the page before the page is printed.
              setTimeout(() => window.print());
            }}
          >
            Imprimir esta página
          </button>
        </>
      )}
    </Menu>
  );
}
