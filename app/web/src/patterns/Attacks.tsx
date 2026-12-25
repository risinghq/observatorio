import type { Count, Patterns } from "../api.ts";
import {
  attackersName,
  formatCount,
  motiveName,
  plural,
  vehicleName,
} from "../format.ts";
import type { Query } from "../router.ts";
import { Demands } from "./Demands.tsx";
import { Section } from "./Section.tsx";
import { Tally } from "./Tally.tsx";

/** Why the acts were done, how the attackers came and what they asked for. */
export function Attacks({
  attacks,
  filters,
}: {
  attacks: Patterns["attacks"];
  filters: Query;
}) {
  const { read, readForMotive, motives, vehicles, attackers, demands } =
    attacks;
  return (
    <>
      {motives.length > 0 && (
        <Section
          title="Por qué atacaron"
          note={`${known(motives, readForMotive)} Es lo que dicen la policía, la familia o la nota, y puede ser solo una hipótesis. No incluye las extorsiones.`}
        >
          <Tally
            counts={motives}
            filter="motive"
            name={motiveName}
            filters={filters}
          />
        </Section>
      )}
      {vehicles.length > 0 && (
        <Section title="Cómo llegaron o huyeron" note={known(vehicles, read)}>
          <Tally
            counts={vehicles}
            filter="vehicle"
            name={vehicleName}
            filters={filters}
          />
        </Section>
      )}
      {attackers.length > 0 && (
        <Section
          title="Cuántos atacaron"
          note={`${known(attackers, read)} Cuenta también a quien manejaba o vigilaba. Es el dato con más errores: úsalo como aproximación.`}
        >
          <Tally
            counts={attackers}
            filter="attackers"
            name={attackersName}
            filters={filters}
          />
        </Section>
      )}
      {demands.length > 0 && (
        <Section
          title="Cuánto piden los extorsionadores"
          note="La mitad de los casos pide menos de la cifra grande y la otra mitad, más. Debajo va el rango donde cae la mitad central. Solo cuenta montos en soles que la prensa publicó, sin rescates por secuestro."
        >
          <Demands demands={demands} filters={filters} />
        </Section>
      )}
    </>
  );
}

const known = (counts: Count[], read: number): string => {
  const acts = counts.reduce((sum, [, n]) => sum + n, 0);
  return `${formatCount(acts)} de ${plural(read, "hecho leído lo dice", "hechos leídos lo dicen")}.`;
};
