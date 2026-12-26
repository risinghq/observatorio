import type { Summary } from "../api.ts";
import { backingName, formatCount, plural } from "../format.ts";
import { Source } from "../parts/Heading.tsx";
import { Part } from "../parts/Part.tsx";
import { Bars } from "./Bars.tsx";
import { casesOf } from "./links.ts";

/** From the most solid to the least, darker to lighter. */
const KINDS = [
  { kind: "oficial", colour: "--ramp-5" },
  { kind: "varios", colour: "--ramp-3" },
  { kind: "uno", colour: "--ramp-2" },
];

/** Who accuses the group, which says how solid the accusations are. */
export function GroupAccusation({
  group,
  summary: { backing, total },
}: {
  group: number;
  summary: Summary;
}) {
  const cases = new Map(backing);
  const alone = cases.get("uno") ?? 0;
  return (
    <Part title="Quién lo acusa" aside={<Source of="prensa" />}>
      <p>
        {alone
          ? `En ${formatCount(alone)} de ${plural(total, "caso", "casos")} lo acusa un solo medio. Confirma antes de usar el dato.`
          : "En ningún caso lo acusa un solo medio."}
      </p>
      <Bars
        rows={KINDS.map(({ kind, colour }) => ({
          key: kind,
          name: backingName(kind),
          cases: cases.get(kind) ?? 0,
          to: casesOf(group, { backing: kind }),
          colour,
        }))}
      />
    </Part>
  );
}
