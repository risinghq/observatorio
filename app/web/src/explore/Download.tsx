import { Link } from "../Link.tsx";
import { Menu } from "../Menu.tsx";
import { dayAgo, periodRange } from "../period.ts";
import { queryString, type Query } from "../router.ts";

/** The acts the filter leaves, as a brief or as files. */
export function Download({ query }: { query: Query }) {
  const filter = queryString(query);
  const { from, to } = periodRange(query);
  // A brief keeps its days, whenever its link is opened.
  const fixed = { ...query, days: "", from, to: to || (from && dayAgo(0)) };
  return (
    <Menu label="Descargar">
      {(close) => (
        <>
          <Link to={{ page: "informe", query: fixed }} onFollow={close}>
            Informe breve para imprimir o copiar
          </Link>
          <a href={`/api/v1/acts.xlsx${filter}`} download onClick={close}>
            Excel
          </a>
          <a href={`/api/v1/acts.zip${filter}`} download onClick={close}>
            Excel con las noticias originales
          </a>
        </>
      )}
    </Menu>
  );
}
