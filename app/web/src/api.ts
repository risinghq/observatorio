import {
  CONFIDENCE_NAMES,
  DOMAIN_NAMES,
  TYPE_NAMES,
} from "../../src/labels.ts";

export type Me = { email: string; role: string };

const ROLE_RANK: Record<string, number> = {
  reader: 1,
  analyst: 2,
  supervisor: 3,
  admin: 4,
};

export function hasRole(me: Me | null, min: string): boolean {
  return me !== null && (ROLE_RANK[me.role] ?? 0) >= (ROLE_RANK[min] ?? 99);
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const body = (await res.json()) as { message?: string; error?: string };
  if (!res.ok) throw new Error(body.message ?? body.error ?? "error");
  return body as T;
}

export async function apiSend<T>(
  path: string,
  method: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as { message?: string; error?: string };
  if (!res.ok) {
    throw new Error(
      data.message ?? SPANISH_ERRORS[data.error ?? ""] ?? data.error ?? "error",
    );
  }
  return data as T;
}

export async function apiUpload<T>(
  path: string,
  text: string,
  contentType: string,
): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": contentType },
    body: text,
  });
  const data = (await res.json()) as { message?: string; error?: string };
  if (!res.ok) {
    throw new Error(
      data.message ?? SPANISH_ERRORS[data.error ?? ""] ?? data.error ?? "error",
    );
  }
  return data as T;
}

export const SPANISH_ERRORS: Record<string, string> = {
  forbidden: "Tu rol no permite esta acción.",
  mentions_not_linked: "Vincula las dos menciones antes de confirmar.",
  no_validity_period: "Este vínculo no admite periodo de validez.",
  already_reviewed: "Ya está revisada.",
  alias_in_use: "Ese alias ya pertenece a otro nodo.",
  evidence_requires_supervisor:
    "Tiene evidencia confirmada: la borra un supervisor.",
  same_node: "Elige dos nodos distintos.",
  cross_domain: "Sólo se fusionan nodos del mismo dominio.",
  document_excluded: "Esta fuente ya se borró una vez y no vuelve a entrar.",
  source_exists: "Esa dirección ya está en la lista de fuentes.",
  invalid_body: "Revisa los datos: falta uno o no tiene el formato esperado.",
};

export {
  CONFIDENCE_NAMES,
  DOMAIN_NAMES,
  EDGE_TYPE_NAMES,
  TYPE_NAMES,
} from "../../src/labels.ts";

export const STATUS_NAMES: Record<string, string> = {
  proposed: "Propuesta",
  linked: "Vinculada",
  confirmed: "Confirmada",
  rejected: "Descartada",
};

export function typeName(code: string): string {
  return TYPE_NAMES[code] ?? code;
}

export function domainName(code: string): string {
  return DOMAIN_NAMES[code] ?? code;
}

export function confidenceName(code: string | null | undefined): string {
  return code ? (CONFIDENCE_NAMES[code] ?? code) : "—";
}
