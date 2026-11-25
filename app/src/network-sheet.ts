import { and, eq, getTableColumns } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { AppDatabase } from "./db/index.ts";
import {
  aliases,
  confidenceLevels,
  documents,
  documentDomains,
  edgeEvidence,
  edges,
  nodes,
} from "./db/schema.ts";
import {
  CONFIDENCE_NAMES,
  DOMAIN_NAMES,
  EDGE_TYPE_NAMES,
  TYPE_NAMES,
} from "./labels.ts";
import { domainList, splitDomains } from "./node-domains.ts";
import { workbook, type Sheet } from "./xlsx.ts";

// The reviewed network as one workbook a reader opens in Excel: every node,
// relation and piece of evidence by name, with Spanish labels and no ids.
export async function networkWorkbook(db: AppDatabase): Promise<Uint8Array> {
  const source = alias(nodes, "source");
  const target = alias(nodes, "target");

  const [nodeRows, aliasRows, edgeRows, evidenceRows, docRows, domainRows] =
    await Promise.all([
      db
        .select({ ...getTableColumns(nodes), domains: domainList(nodes.id) })
        .from(nodes)
        .orderBy(nodes.name),
      db.select().from(aliases),
      db
        .select({
          id: edges.id,
          type: edges.type,
          validFrom: edges.validFrom,
          validTo: edges.validTo,
          source: source.name,
          sourceType: source.type,
          target: target.name,
          targetType: target.type,
          domain: edges.typeDomain,
        })
        .from(edges)
        .innerJoin(source, eq(source.id, edges.sourceId))
        .innerJoin(target, eq(target.id, edges.targetId))
        .orderBy(source.name, edges.type, target.name),
      db
        .select({
          edgeId: edgeEvidence.edgeId,
          confidence: edgeEvidence.confidence,
          reviewed: edgeEvidence.reviewed,
          excerpt: edgeEvidence.excerpt,
          title: documents.title,
          outlet: documents.outlet,
          published: documents.published,
          ref: documents.ref,
        })
        .from(edgeEvidence)
        .innerJoin(
          confidenceLevels,
          and(
            eq(confidenceLevels.domain, edgeEvidence.confidenceDomain),
            eq(confidenceLevels.code, edgeEvidence.confidence),
          ),
        )
        .leftJoin(documents, eq(documents.id, edgeEvidence.documentId))
        .orderBy(confidenceLevels.rank),
      db
        .select({
          id: documents.id,
          title: documents.title,
          outlet: documents.outlet,
          published: documents.published,
          ref: documents.ref,
          domain: documents.domain,
          summary: documents.summary,
        })
        .from(documents)
        .orderBy(documents.published),
      db.select().from(documentDomains),
    ]);

  const aliasesByNode = new Map<number, string[]>();
  for (const a of aliasRows) {
    aliasesByNode.set(a.nodeId, [
      ...(aliasesByNode.get(a.nodeId) ?? []),
      a.alias,
    ]);
  }
  // Evidence comes strongest first, so the first row per edge is its confidence.
  const evidenceByEdge = new Map<number, typeof evidenceRows>();
  for (const ev of evidenceRows) {
    evidenceByEdge.set(ev.edgeId, [
      ...(evidenceByEdge.get(ev.edgeId) ?? []),
      ev,
    ]);
  }

  const relations: Sheet = {
    name: "Relaciones",
    header: [
      "Origen",
      "Tipo de origen",
      "Relación",
      "Destino",
      "Tipo de destino",
      "Dominio",
      "Confianza",
      "Evidencias",
      "Desde",
      "Hasta",
    ],
    widths: [30, 16, 14, 30, 16, 18, 14, 11, 12, 12],
    rows: edgeRows.map((e) => {
      const evidence = evidenceByEdge.get(e.id) ?? [];
      return [
        e.source,
        label(TYPE_NAMES, e.sourceType),
        label(EDGE_TYPE_NAMES, e.type),
        e.target,
        label(TYPE_NAMES, e.targetType),
        label(DOMAIN_NAMES, e.domain),
        evidence[0] ? label(CONFIDENCE_NAMES, evidence[0].confidence) : "",
        evidence.length,
        e.validFrom,
        e.validTo,
      ];
    }),
  };

  const evidence: Sheet = {
    name: "Evidencia",
    header: [
      "Origen",
      "Relación",
      "Destino",
      "Confianza",
      "Revisado",
      "Extracto",
      "Fuente",
      "Medio",
      "Fecha",
      "Enlace",
    ],
    widths: [30, 14, 30, 14, 10, 60, 40, 18, 12, 40],
    rows: edgeRows.flatMap((e) =>
      (evidenceByEdge.get(e.id) ?? []).map((ev) => [
        e.source,
        label(EDGE_TYPE_NAMES, e.type),
        e.target,
        label(CONFIDENCE_NAMES, ev.confidence),
        ev.reviewed ? "Sí" : "No",
        ev.excerpt,
        ev.title,
        ev.outlet,
        ev.published,
        ev.ref,
      ]),
    ),
  };

  const nodeSheet: Sheet = {
    name: "Nodos",
    header: [
      "Nombre",
      "Tipo",
      "Dominios",
      "Departamento",
      "Ubigeo",
      "Alias",
      "Notas",
    ],
    widths: [30, 16, 18, 16, 10, 30, 40],
    rows: nodeRows.map((n) => [
      n.name,
      label(TYPE_NAMES, n.type),
      splitDomains(n.domains)
        .map((d) => label(DOMAIN_NAMES, d))
        .join("; "),
      n.departamento,
      n.ubigeo,
      (aliasesByNode.get(n.id) ?? []).join("; "),
      n.notes,
    ]),
  };

  const docSheet: Sheet = {
    name: "Fuentes",
    header: ["Título", "Medio", "Fecha", "Dominio", "Enlace", "Resumen"],
    widths: [50, 18, 12, 18, 40, 60],
    rows: docRows.map((d) => [
      d.title,
      d.outlet,
      d.published,
      [
        ...new Set([
          d.domain,
          ...domainRows
            .filter((x) => x.documentId === d.id)
            .map((x) => x.domain),
        ]),
      ]
        .map((domain) => label(DOMAIN_NAMES, domain))
        .join(", "),
      d.ref,
      d.summary,
    ]),
  };

  return workbook([relations, evidence, nodeSheet, docSheet]);
}

function label(names: Record<string, string>, code: string | null): string {
  return code ? (names[code] ?? code) : "";
}
