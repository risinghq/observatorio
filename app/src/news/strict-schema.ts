import type { Schema } from "./misfits.ts";

/**
 * The schema as OpenAI's strict mode takes it: an object names all its fields
 * as required, so one that may be left out is null instead.
 */
export function strict(schema: Schema): object {
  if (schema.items) return { ...schema, items: strict(schema.items) };
  if (!schema.properties) return schema;

  const required = new Set(schema.required);
  const fields = Object.entries(schema.properties).map(([name, field]) => [
    name,
    required.has(name)
      ? strict(field)
      : { anyOf: [strict(field), { type: "null" }] },
  ]);

  return {
    ...schema,
    additionalProperties: false,
    required: Object.keys(schema.properties),
    properties: Object.fromEntries(fields) as object,
  };
}
