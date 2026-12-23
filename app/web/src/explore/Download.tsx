import { Menu } from "../Menu.tsx";

/** The acts the filter leaves, as files. */
export function Download({ filter }: { filter: string }) {
  return (
    <Menu label="Descargar">
      {(close) => (
        <>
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
