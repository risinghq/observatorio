import { RAMP } from "./data.ts";

/** The legend's rows for the colours between `cuts`. */
export function Ramp({
  cuts,
  format,
  first,
}: {
  cuts: number[];
  format: (n: number) => string;
  /** Names the lowest value, where "less than" would hide that zero is out. */
  first?: string;
}) {
  return RAMP.slice(RAMP.length - 1 - cuts.length).map((colour, k) => {
    const from = k === 0 ? first : format(cuts[k - 1]!);
    const to = cuts[k] === undefined ? undefined : format(cuts[k]!);
    return (
      <li key={colour}>
        <i style={{ background: colour }} />
        {to === undefined
          ? `${from ?? "0"} o más`
          : from === undefined
            ? `Menos de ${to}`
            : `De ${from} a menos de ${to}`}
      </li>
    );
  });
}
