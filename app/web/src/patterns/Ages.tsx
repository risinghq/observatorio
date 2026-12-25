import type { Patterns } from "../api.ts";
import { formatCount } from "../format.ts";
import css from "./Ages.module.css";

/** The dead of each age, men and women in one bar. */
export function Ages({ ages }: Pick<Patterns, "ages">) {
  const most = Math.max(1, ...ages.map((a) => a.men + a.women));
  const width = (people: number) => ({ width: `${(100 * people) / most}%` });
  return (
    <table className={css.table}>
      <thead>
        <tr>
          <th scope="col">Años</th>
          <th scope="col">
            <i className={css.men} /> Hombres
          </th>
          <th scope="col">
            <i className={css.women} /> Mujeres
          </th>
        </tr>
      </thead>
      <tbody>
        {ages.map(({ from, men, women }, at) => {
          const next = ages[at + 1]?.from;
          return (
            <tr key={from}>
              <th scope="row">
                {next === undefined ? `${from} o más` : `${from} a ${next - 1}`}
                <span className={css.bar} aria-hidden>
                  <i className={css.men} style={width(men)} />
                  <i className={css.women} style={width(women)} />
                </span>
              </th>
              <td>{formatCount(men)}</td>
              <td>{formatCount(women)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
