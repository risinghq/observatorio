import { z } from "zod";

/** The parts of JSON Schema the prompts use. */
export type Schema = {
  type?: string | string[];
  required?: readonly string[];
  properties?: Record<string, Schema>;
  items?: Schema;
};

export const checker = (schema: object) =>
  z.fromJSONSchema(schema as z.core.JSONSchema.JSONSchema);

/**
 * Drops the fields the schema does not know, and the optional ones whose value
 * it refuses, such as a count of 0. One of those does not spoil an answer.
 */
export function withoutMisfits(answer: unknown, schema: Schema): unknown {
  if (Array.isArray(answer) && schema.items)
    return answer.map((item) => withoutMisfits(item, schema.items!));
  if (!answer || typeof answer !== "object" || !schema.properties)
    return answer;

  const required = new Set(schema.required);
  const kept = Object.entries(answer).flatMap(([name, value]) => {
    const field = schema.properties![name];
    if (!field) return [];
    if (!required.has(name) && !checker(field).safeParse(value).success)
      return [];
    return [[name, withoutMisfits(value, field)]];
  });

  return Object.fromEntries(kept) as unknown;
}

/** The answer without its misfits. Throws when the rest breaks the schema. */
export const fitted = (answer: unknown, schema: object): unknown =>
  checker(schema).parse(withoutMisfits(answer, schema as Schema));
