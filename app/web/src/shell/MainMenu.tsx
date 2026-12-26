import { Link } from "../Link.tsx";
import { Menu } from "../Menu.tsx";
import type { Place } from "../router.ts";
import { Segmented } from "../Segmented.tsx";
import { chooseTheme, useTheme, type Theme } from "../theme.ts";
import css from "./MainMenu.module.css";

const THEMES: { value: Theme; label: string }[] = [
  { value: "auto", label: "Automático" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];

/** What is not a section: the other pages, the theme and the way out. */
export function MainMenu({
  area,
  manages,
  logout,
}: {
  area: string;
  manages: boolean;
  /** Absent when the server asks for no login. */
  logout?: () => void;
}) {
  const theme = useTheme();
  const query = { place: area };
  const links: { name: string; to: Place }[] = [
    {
      name: "Distritos donde sube la extorsión",
      to: { page: "alzas", query },
    },
    {
      name: "Víctimas y horas",
      to: { page: "victimas", query: { ...query, days: "365" } },
    },
    { name: "Denuncias oficiales", to: { page: "mapa" } },
    { name: "Cobertura de la prensa", to: { page: "cobertura" } },
    ...(manages
      ? [{ name: "Usuarios", to: { page: "usuarios" } as const }]
      : []),
  ];

  return (
    <Menu label="Menú">
      {(close) => (
        <>
          {links.map(({ name, to }) => (
            <Link key={name} to={to} onFollow={close}>
              {name}
            </Link>
          ))}
          <div className={css.theme}>
            <span>Pantalla</span>
            <Segmented
              label="Colores de la pantalla"
              options={THEMES}
              value={theme}
              onPick={chooseTheme}
            />
          </div>
          {logout && (
            <button type="button" onClick={logout}>
              Salir
            </button>
          )}
        </>
      )}
    </Menu>
  );
}
