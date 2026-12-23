import { useState } from "react";

import type { ActSources, Step } from "../api.ts";
import { formatWhen, outcomeName, plural } from "../format.ts";
import { SourceList } from "./SourceList.tsx";
import css from "./Timeline.module.css";

/** Steps shown at first: the ones the press told most. */
const MAIN = 8;

/** How a crime went on, each moment with the stories that tell it. */
export function Timeline({
  steps,
  sources,
  onTakeOut,
}: Pick<ActSources, "steps" | "sources"> & {
  /** Takes stories out of the case. Absent when the reader may not. */
  onTakeOut?: (incidents: number[]) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? steps : mainSteps(steps);
  return (
    <section className={css.timeline}>
      <h4>Cómo siguió el caso</h4>
      <ol className={css.steps}>
        {shown.map((step) => (
          <li key={step.id}>
            <p>
              <b>{formatWhen(step)}</b> · {outcomeName(step.outcome)}
              {!step.dated && (
                <span className="muted"> (fecha de publicación)</span>
              )}
            </p>
            <p>{step.summary}</p>
            <details>
              <summary>{plural(step.stories, "noticia", "noticias")}</summary>
              <SourceList
                sources={sources.filter((s) => s.step === step.id)}
                onTakeOut={onTakeOut}
              />
            </details>
          </li>
        ))}
      </ol>
      {shown.length < steps.length && (
        <p>
          <button type="button" className="link" onClick={() => setAll(true)}>
            Ver todo ({steps.length})
          </button>
        </p>
      )}
    </section>
  );
}

function mainSteps(steps: Step[]): Step[] {
  const main = new Set(
    steps.toSorted((a, b) => b.stories - a.stories).slice(0, MAIN),
  );
  return steps.filter((s) => main.has(s));
}
