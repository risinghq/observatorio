import { eq } from "drizzle-orm";

import type { Config } from "./config.ts";
import type { AppDatabase } from "./db/index.ts";
import { ensureLocalAdmin } from "./auth.ts";
import { claims, mentions, nodeAttributes, nodes } from "./db/schema.ts";
import { getOrCreateDocument, insertEdge, insertNode } from "./rules.ts";
import { loadCatalogDir } from "./catalogs.ts";

function mulberry32(initial: number): () => number {
  let a = initial >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rand: () => number, xs: readonly T[]): T {
  return xs[Math.floor(rand() * xs.length)]!;
}

const ORG_SUFFIX = ["Norte", "Sur", "Centro", "Puerto", "Valle", "Costa"];
const ORG_KIND = ["Clan", "Red", "Grupo", "Familia", "Banda"];
const COMPANY_KIND = ["Transportes", "Comercial", "Inversiones", "Servicios"];
const PLACES = [
  "Mercado Central",
  "Terminal Terrestre",
  "Zona Portuaria",
  "Cerro Alto",
  "Villa Rivera",
  "Barrio Norte",
  "Sector Industrial",
  "Puerto Chico",
];
const DEPARTAMENTOS = [
  "Lima",
  "Callao",
  "Arequipa",
  "Piura",
  "La Libertad",
  "Cusco",
];
const OUTLETS = [
  "Diario Costero",
  "Radio Andina",
  "Portal Norte",
  "Semanario Regional",
  "Agencia Andes",
];
const CONFIDENCES = ["judicial", "investigacion", "prensa", "hipotesis"];
const EVENT_TYPES = ["extorsion", "homicidio", "incautacion"] as const;
const PERSON_FIRST = ["Anibal", "Rosa", "Melchor", "Irene", "Dante", "Nora"];
const PERSON_LAST = [
  "Quispe",
  "Salcedo",
  "Vergara",
  "Andrade",
  "Poma",
  "Reyes",
];

export async function seed(db: AppDatabase, config: Config): Promise<void> {
  await loadCatalogDir(db, config.catalogsDir);
  await ensureLocalAdmin(db, config);

  const rand = mulberry32(20261124);
  const domain = "crimen-organizado";

  const docIds: number[] = [];
  for (let i = 0; i < 40; i++) {
    const d = `2026-${String(1 + (i % 10)).padStart(2, "0")}-${String(
      1 + (i % 27),
    ).padStart(2, "0")}`;
    docIds.push(
      await getOrCreateDocument(db, {
        ref: `https://example.org/noticia/${1000 + i}`,
        outlet: pick(rand, OUTLETS),
        published: d,
        title: `Nota ${i + 1}: operativo y hechos reportados`,
        summary: `Resumen sintético ${i + 1} para el dominio.`,
        domain,
      }),
    );
  }

  const orgs: number[] = [];
  for (let i = 0; i < 8; i++) {
    orgs.push(
      await insertNode(db, config, {
        name: `${pick(rand, ORG_KIND)} ${pick(rand, ORG_SUFFIX)} ${i + 1}`,
        domain,
        type: "organization",
        departamento: pick(rand, DEPARTAMENTOS),
        aliases: [`${pick(rand, ORG_SUFFIX)}-${i + 1}`],
      }),
    );
  }

  const companies: number[] = [];
  for (let i = 0; i < 8; i++) {
    companies.push(
      await insertNode(db, config, {
        name: `${pick(rand, COMPANY_KIND)} ${pick(rand, ORG_SUFFIX)} S.A.C. ${i + 1}`,
        domain,
        type: "company",
        departamento: pick(rand, DEPARTAMENTOS),
      }),
    );
  }

  const places: number[] = [];
  for (let i = 0; i < 8; i++) {
    places.push(
      await insertNode(db, config, {
        name: pick(rand, PLACES),
        domain,
        type: "place",
        departamento: pick(rand, DEPARTAMENTOS),
        ubigeo: `15${String(1000 + i)}`,
      }),
    );
  }

  const events: number[] = [];
  for (let i = 0; i < 20; i++) {
    const type = pick(rand, EVENT_TYPES);
    const id = await insertNode(db, config, {
      name: `Hecho ${type} ${i + 1}`,
      domain,
      type,
      departamento: pick(rand, DEPARTAMENTOS),
    });
    await db.insert(nodeAttributes).values({
      nodeId: id,
      key: "date",
      value: `2026-${String(1 + (i % 10)).padStart(2, "0")}-${String(
        1 + (i % 27),
      ).padStart(2, "0")}`,
    });
    events.push(id);
  }

  const persons: number[] = [];
  if (config.allowPersons) {
    for (let i = 0; i < 12; i++) {
      persons.push(
        await insertNode(db, config, {
          name: `${pick(rand, PERSON_FIRST)} ${pick(rand, PERSON_LAST)} Sintético ${i + 1}`,
          domain,
          type: "person",
          departamento: pick(rand, DEPARTAMENTOS),
        }),
      );
    }
  }

  const evidenceFor = () => [
    {
      documentId: pick(rand, docIds),
      confidence: pick(rand, CONFIDENCES),
      excerpt: "Pasaje parafraseado que sustenta el vínculo.",
    },
  ];

  let edgeCount = 0;
  const link = async (
    sourceId: number,
    targetId: number,
    type: string,
    d = domain,
  ) => {
    try {
      await insertEdge(db, {
        sourceId,
        targetId,
        domain: d,
        type,
        evidence: evidenceFor(),
      });
      edgeCount++;
    } catch {
      // skip duplicate or disallowed pairs deterministically
    }
  };

  for (const org of orgs) {
    for (const place of places) {
      if (rand() < 0.4) await link(org, place, "OPERATES_IN");
    }
    for (const ev of events) {
      const r = rand();
      if (r < 0.22) await link(org, ev, "EXECUTES");
      else if (r < 0.4) await link(org, ev, "PARTICIPATES_IN");
    }
  }
  for (const p of persons) {
    const org = pick(rand, orgs);
    await link(p, org, "MEMBER_OF");
    if (rand() < 0.3) await link(p, org, "LEADS");
    for (const ev of events) {
      if (rand() < 0.2) await link(p, ev, "PARTICIPATES_IN");
    }
  }

  const nino = "el-nino";
  const ninoOrgs: number[] = [];
  const ninoPlaces: number[] = [];
  for (let i = 0; i < 4; i++) {
    ninoOrgs.push(
      await insertNode(db, config, {
        name: `Institución ${pick(rand, ORG_SUFFIX)} ${i + 1}`,
        domain: nino,
        type: "organization",
      }),
    );
    ninoPlaces.push(
      await insertNode(db, config, {
        name: pick(rand, PLACES),
        domain: nino,
        type: "place",
        departamento: pick(rand, DEPARTAMENTOS),
      }),
    );
  }
  for (let i = 0; i < 8; i++) {
    const ev = await insertNode(db, config, {
      name: `Alerta ${i + 1}`,
      domain: nino,
      type: "alerta",
      departamento: pick(rand, DEPARTAMENTOS),
    });
    await link(pick(rand, ninoOrgs), ev, "EMITS", nino);
    await link(ev, pick(rand, ninoPlaces), "AFFECTS", nino);
  }

  const namedNodes = await db
    .select({ id: nodes.id, name: nodes.name })
    .from(nodes)
    .where(eq(nodes.domain, domain));
  const someOrg = namedNodes.find((n) => n.id === orgs[0])!;
  const somePlace = namedNodes.find((n) => n.id === places[0])!;
  const mentionIds: number[] = [];
  const mentionSeeds: {
    name: string;
    doc: number;
    nodeId?: number;
    status?: "proposed" | "linked";
  }[] = [
    {
      name: someOrg.name,
      doc: docIds[0]!,
      nodeId: someOrg.id,
      status: "linked",
    },
    {
      name: somePlace.name,
      doc: docIds[0]!,
      nodeId: somePlace.id,
      status: "linked",
    },
    { name: "Clan del Puerto", doc: docIds[1]! },
    { name: "Los Andes", doc: docIds[2]! },
    { name: "Transportes Rivera", doc: docIds[3]! },
    { name: "Terminal Norte", doc: docIds[4]! },
    { name: "Red del Valle", doc: docIds[5]! },
    { name: "Banda Chica", doc: docIds[6]! },
  ];
  for (const m of mentionSeeds) {
    const row = await db
      .insert(mentions)
      .values({
        documentId: m.doc,
        nodeId: m.nodeId ?? null,
        status: m.status ?? "proposed",
        proposedName: m.name,
        excerpt: `…${m.name} aparece mencionado en el texto…`,
      })
      .returning({ id: mentions.id })
      .get();
    mentionIds.push(row!.id);
  }
  await db.insert(claims).values([
    {
      documentId: docIds[0]!,
      subjectMentionId: mentionIds[0]!,
      objectMentionId: mentionIds[1]!,
      typeDomain: domain,
      type: "OPERATES_IN",
      confidence: "prensa",
      excerpt: "La organización opera en el lugar, según la nota.",
    },
    {
      documentId: docIds[1]!,
      subjectMentionId: mentionIds[2]!,
      objectMentionId: mentionIds[3]!,
      typeDomain: domain,
      type: "LEADS",
      confidence: "investigacion",
      excerpt: "El clan controla la red, según la investigación.",
    },
    {
      documentId: docIds[3]!,
      subjectMentionId: mentionIds[4]!,
      objectMentionId: mentionIds[5]!,
      typeDomain: domain,
      type: "OPERATES_IN",
      confidence: "prensa",
      excerpt: "La empresa trabaja desde el terminal.",
    },
    {
      documentId: docIds[5]!,
      subjectMentionId: mentionIds[6]!,
      objectMentionId: mentionIds[7]!,
      typeDomain: domain,
      type: "MEMBER_OF",
      confidence: "hipotesis",
      excerpt: "Posible integración de la banda en la red.",
    },
  ]);

  console.log(
    `seed: ${orgs.length + companies.length + places.length + events.length + persons.length + ninoOrgs.length + ninoPlaces.length + 8} nodes, ${edgeCount} edges, ${docIds.length} documents, ${mentionIds.length} mentions`,
  );
}
