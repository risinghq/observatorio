import { crimeName } from "../format.ts";
import type { Query } from "../router.ts";
import { Segmented } from "../Segmented.tsx";

const CRIMES = ["", "homicidio", "sicariato", "extorsion", "secuestro"].map(
  (value) => ({ value, label: value ? crimeName(value) : "Todos" }),
);

/** The crimes against people, one of them at a time. */
export function CrimePick({
  query: { crime = "" },
  change,
}: {
  query: Query;
  change: (values: Query) => void;
}) {
  return (
    <Segmented
      label="Delito"
      options={CRIMES}
      value={CRIMES.some((c) => c.value === crime) ? crime : null}
      onPick={(value) => change({ crime: value })}
    />
  );
}
