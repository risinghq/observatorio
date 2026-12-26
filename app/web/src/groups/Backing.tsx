import { plural } from "../format.ts";
import css from "./Backing.module.css";

export type BackingCounts = Record<"oficial" | "varios" | "uno", number>;

const KINDS = ["oficial", "varios", "uno"] as const;
const SHORT = {
  oficial: "El Estado",
  varios: "Varios medios",
  uno: "Un solo medio",
};

/** How many of the accusations each kind of source makes, as one bar. */
export function BackingBar({ counts }: { counts: BackingCounts }) {
  return (
    <span className={css.bar} aria-hidden="true">
      {KINDS.filter((kind) => counts[kind]).map((kind) => (
        <i key={kind} data-of={kind} style={{ flexGrow: counts[kind] }} />
      ))}
    </span>
  );
}

/** The best backing the accusations have, in words. */
export function backingText({ oficial, varios, uno }: BackingCounts): string {
  const total = oficial + varios + uno;
  if (oficial) return `El Estado, en ${oficial} de ${total}`;
  if (varios) return `Varios medios, en ${varios} de ${total}`;
  return `Un solo medio en ${plural(total, "caso", "casos")}`;
}

/** What each tone of the bar stands for. */
export function BackingKey() {
  return (
    <ul className={css.key} aria-label="Quién lo acusa">
      {KINDS.map((kind) => (
        <li key={kind}>
          <i data-of={kind} /> {SHORT[kind]}
        </li>
      ))}
    </ul>
  );
}
