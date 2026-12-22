import { useState, type ReactNode } from "react";

import { useApi } from "./api.ts";

/** A long list, one page of the API at a time. Key it by `path`. */
export function Pages<T>({
  path,
  children,
}: {
  path: (page: number) => string;
  children: (answer: T) => { rows: ReactNode; full: boolean };
}) {
  const [count, setCount] = useState(1);
  return Array.from({ length: count }, (_, page) => (
    <Chunk<T>
      key={page}
      path={path(page)}
      more={page === count - 1 ? () => setCount(count + 1) : undefined}
    >
      {children}
    </Chunk>
  ));
}

function Chunk<T>({
  path,
  more,
  children,
}: {
  path: string;
  more?: () => void;
  children: (answer: T) => { rows: ReactNode; full: boolean };
}) {
  const { data, error } = useApi<T>(path);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="empty">Cargando…</p>;
  const { rows, full } = children(data);
  return (
    <>
      {rows}
      {full && more && (
        <button type="button" className="more" onClick={more}>
          Mostrar más
        </button>
      )}
    </>
  );
}
