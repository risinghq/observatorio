import { READING_PROMPT, READING_SCHEMA } from "./incidents.ts";
import type { Note, Reader, Reading } from "./incidents.ts";

/** One question to a model, answered in the shape of the schema. */
export type Ask = <T>(question: {
  model: string;
  system: string;
  schema: object;
  prompt: string;
  /** What the prompt is about. The session reads it as JSON. */
  input: unknown;
}) => Promise<T>;

/** Models count days badly, and "el lunes" needs the day the story came out. */
const weekday = (published: string | null) =>
  published &&
  new Date(`${published.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-PE", {
    weekday: "long",
    timeZone: "UTC",
  });

/** A note as a model gets it. */
export const dated = (note: Note) => ({
  ...note,
  weekday: weekday(note.published),
});

export const modelReader =
  (ask: Ask): Reader =>
  async (notes, model) =>
    (
      await ask<{ stories: Reading[] }>({
        model,
        system: READING_PROMPT,
        schema: READING_SCHEMA,
        prompt: "Extrae los hechos de cada nota de la entrada estándar.",
        input: notes.map(dated),
      })
    ).stories;
