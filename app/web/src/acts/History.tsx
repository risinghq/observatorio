import { useState } from "react";

import type { ActSource, ActSources, Step } from "../api.ts";
import { formatWhen, outcomeName, plural } from "../format.ts";
import css from "./History.module.css";
import { SourceList } from "./SourceList.tsx";

/** Steps shown at first: the ones the press told most. */
const MAIN = 8;

/** What was told and when, each moment beside the stories that tell it. */
export function History({
  steps,
  sources,
  onTakeOut,
}: Pick<ActSources, "steps" | "sources"> & {
  /** Takes stories out of the case. Absent when the reader may not. */
  onTakeOut?: (incidents: number[]) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? steps : mainSteps(steps);
  const byStep = Map.groupBy(sources, (s) => s.step);
  return (
    <div className={css.history}>
      <ol>
        {shown.map((step) => (
          <Moment
            key={step.id}
            step={step}
            sources={byStep.get(step.id) ?? []}
            onTakeOut={onTakeOut}
          />
        ))}
      </ol>
      {shown.length < steps.length && (
        <button type="button" onClick={() => setAll(true)}>
          Ver los {steps.length} momentos
        </button>
      )}
    </div>
  );
}

function Moment({
  step,
  sources,
  onTakeOut,
}: {
  step: Step;
  sources: ActSource[];
  onTakeOut?: (incidents: number[]) => void;
}) {
  return (
    <li className={css.moment}>
      <p>
        <b className={css.when}>{formatWhen(step)}</b>
        {step.outcome !== "otro" && outcomeName(step.outcome)}
        {!step.dated && <span className={css.note}>Fecha de publicación</span>}
      </p>
      <p className={css.told}>{step.summary}</p>
      <div>
        <p className="muted">{plural(sources.length, "noticia", "noticias")}</p>
        <SourceList sources={sources} onTakeOut={onTakeOut} />
      </div>
    </li>
  );
}

function mainSteps(steps: Step[]): Step[] {
  const main = new Set(
    steps.toSorted((a, b) => b.stories - a.stories).slice(0, MAIN),
  );
  return steps.filter((s) => main.has(s));
}
