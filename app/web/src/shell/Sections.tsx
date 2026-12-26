import { Link } from "../Link.tsx";
import type { Page, Place } from "../router.ts";
import css from "./Sections.module.css";

const SECTIONS: { name: string; opens: Page; holds: Page[] }[] = [
  { name: "Hoy", opens: "hoy", holds: ["hoy"] },
  { name: "Seguimiento", opens: "seguimiento", holds: ["seguimiento"] },
  {
    name: "Lugares",
    opens: "donde",
    holds: ["donde", "alzas", "victimas", "cobertura"],
  },
  {
    name: "Casos",
    opens: "explorar",
    holds: ["explorar", "hechos", "noticias"],
  },
  { name: "Grupos", opens: "grupos", holds: ["grupos"] },
];

/** The five sections, in the bar on a desk and under the thumb on a phone. */
export function Sections({ page, area }: { page: Page; area: string }) {
  return (
    <nav className={css.sections} aria-label="Secciones">
      {SECTIONS.map(({ name, opens, holds }) => (
        <Link
          key={name}
          to={{ page: opens, query: { place: area } } satisfies Place}
          aria-current={holds.includes(page) ? "page" : undefined}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
