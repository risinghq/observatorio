import type { NewStep } from "../../../src/news/whats-new.ts";
import { formatWhen, outcomeName } from "../format.ts";
import css from "./NewSteps.module.css";

/** What a known case did since the user last looked. */
export function NewSteps({ steps }: { steps: NewStep[] }) {
  return (
    <ul className={css.steps}>
      {steps.map((s) => (
        <li key={s.id}>
          <b>
            {s.outcome !== "otro" && `${outcomeName(s.outcome)}, `}
            {formatWhen(s)}.
          </b>{" "}
          {s.summary}
        </li>
      ))}
    </ul>
  );
}
