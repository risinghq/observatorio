import type { BriefSource } from "../../../src/news/brief.ts";
import { formatDay } from "../format.ts";
import css from "./Sources.module.css";

/**
 * The numbered stories of a brief. Their titles and addresses can name people,
 * so the paper carries only the outlet and the day, and the link opens the rest.
 */
export function Sources({ sources }: { sources: BriefSource[] }) {
  return (
    <ol className={css.sources}>
      {sources.map((s, at) => (
        <li key={`${at} ${s.url}`}>
          [{at + 1}]{" "}
          <a href={s.url} target="_blank" rel="noreferrer">
            {s.outlet}, {formatDay(s.published)}
          </a>
        </li>
      ))}
    </ol>
  );
}
