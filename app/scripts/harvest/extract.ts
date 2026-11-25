import { z } from "zod";

import type { Catalog } from "../../src/catalogs.ts";
import type { HarvestDocument } from "../../src/harvest.ts";
import type { FeedItem } from "./feeds.ts";

// The model's JSON mode guarantees JSON, not the schema; the API checks types
// and codes against the catalog, so this only checks the shape.
const extraction = z.object({
  relevant: z.boolean(),
  summary: z.string(),
  mentions: z.array(
    z.object({ name: z.string(), type: z.string(), excerpt: z.string() }),
  ),
  claims: z.array(
    z.object({
      subject: z.string(),
      type: z.string(),
      object: z.string(),
      confidence: z.string(),
      excerpt: z.string(),
    }),
  ),
});

export type Extraction = z.infer<typeof extraction>;

/** Parses the model's reply; throws with the reason when it is not one. */
export function parseExtraction(reply: string): Extraction {
  return extraction.parse(JSON.parse(reply));
}

// The system prompt carries the schema; DeepSeek's JSON mode takes no schema.
export type Task = { system: string; schema: object };

function extractableTypes(catalog: Catalog, allowPersons: boolean) {
  return catalog.node_types.filter((t) => allowPersons || !t.is_person);
}

/** The system prompt and output schema for one domain's extraction. */
export function buildTask(catalog: Catalog, allowPersons: boolean): Task {
  const types = extractableTypes(catalog, allowPersons);
  const codes = new Set(types.map((t) => t.code));
  const edges = catalog.edge_types.filter(
    (e) =>
      e.source.some((s) => codes.has(s)) && e.target.some((t) => codes.has(t)),
  );
  const typeLines = types.map((t) =>
    t.parent ? `- ${t.code} (un tipo de ${t.parent})` : `- ${t.code}`,
  );
  const edgeLines = edges.map(
    (e) =>
      `- ${e.code}: ${e.definition} De ${e.source.join(" o ")} a ${e.target.join(" o ")}.`,
  );
  const confidenceLines = catalog.confidence_levels.map(
    (c) => `- ${c.code}: ${c.criterion}`,
  );
  const system = [
    "Eres analista de un observatorio peruano. Lees una nota de prensa y",
    "extraes lo que la nota afirma, sin suponer nada que no diga.",
    "",
    `Dominio: ${catalog.harvest?.description.trim() ?? catalog.domain}`,
    "",
    "relevant es true solo si la nota trata de hechos en el Perú que caen en",
    "este dominio. Si es false, deja las listas vacías.",
    "",
    "summary: dos o tres oraciones en español, con tus propias palabras, sin",
    "copiar frases de la nota.",
    "",
    "mentions: cada entidad con nombre propio que la nota vincula al dominio,",
    "una vez, con el nombre más completo que usa la nota. Tipos:",
    ...typeLines,
    allowPersons
      ? ""
      : "No extraigas personas naturales: ni nombres ni alias de personas.",
    "",
    "claims: relaciones entre dos menciones, nombradas exactamente como en",
    "mentions. Tipos:",
    ...edgeLines,
    "Confianza, según la fuente que la nota cita:",
    ...confidenceLines,
    "",
    "Cada excerpt es una cita literal y breve de la nota, de menos de 200",
    "caracteres, que sustenta la mención o la relación.",
  ].join("\n");

  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["relevant", "summary", "mentions", "claims"],
    properties: {
      relevant: { type: "boolean" },
      summary: { type: "string" },
      mentions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "type", "excerpt"],
          properties: {
            name: { type: "string" },
            type: { enum: types.map((t) => t.code) },
            excerpt: { type: "string" },
          },
        },
      },
      claims: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["subject", "type", "object", "confidence", "excerpt"],
          properties: {
            subject: { type: "string" },
            type: { enum: edges.map((e) => e.code) },
            object: { type: "string" },
            confidence: {
              enum: catalog.confidence_levels.map((c) => c.code),
            },
            excerpt: { type: "string" },
          },
        },
      },
    },
  };
  const reply = [
    "",
    "Responde solo con un objeto JSON que cumpla este JSON Schema:",
    JSON.stringify(schema),
  ].join("\n");
  return { system: system + reply, schema };
}

/** The note as the model reads it in the user message. */
export function noteText(item: FeedItem, text: string): string {
  return [
    `Medio: ${item.outlet}`,
    `Fecha: ${item.published ?? "sin fecha"}`,
    `Título: ${item.title}`,
    "",
    text,
  ].join("\n");
}

/**
 * The document the API stores. Claims name their mentions and the API takes
 * indices. A claim that names no mention is dropped, as the API drops a claim
 * its rules refuse, so the story's other facts still land.
 */
export function toDocument(
  item: FeedItem,
  domain: string,
  x: Extraction,
): { document: HarvestDocument; dropped: string[] } {
  const index = new Map<string, number>();
  x.mentions.forEach((m, i) => {
    const key = m.name.trim().toLowerCase();
    if (!index.has(key)) index.set(key, i);
  });
  const find = (name: string) => index.get(name.trim().toLowerCase());
  const dropped: string[] = [];
  const claims = x.claims.flatMap((c) => {
    const subject = find(c.subject);
    const object = find(c.object);
    if (subject === undefined || object === undefined) {
      dropped.push(`unknown mention: ${c.subject} -> ${c.object}`);
      return [];
    }
    return [
      {
        subject,
        object,
        type: c.type,
        confidence: c.confidence,
        excerpt: c.excerpt,
      },
    ];
  });
  const document = {
    ref: item.ref,
    outlet: item.outlet,
    published: item.published,
    title: item.title,
    summary: x.summary,
    domain,
    mentions: x.mentions,
    claims,
  };
  return { document, dropped };
}
