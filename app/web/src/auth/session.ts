export type Role = "reader" | "analyst" | "supervisor" | "admin";
export type User = { email: string; role: Role };
export type Session = { user: User; login: boolean };

export const ROLE_NAMES: Record<Role, string> = {
  reader: "Lectura",
  analyst: "Analista",
  supervisor: "Supervisión",
  admin: "Administración",
};

const ERRORS: Record<string, string> = {
  unknown_passkey:
    "Esa llave de acceso no tiene cuenta aquí. Pide un enlace nuevo a quien administra el observatorio.",
  passkey_failed: "No se pudo comprobar la llave de acceso. Vuelve a intentar.",
  expired: "Pasó demasiado tiempo. Vuelve a intentar.",
  invalid_link:
    "Este enlace ya no sirve. Pide uno nuevo a quien administra el observatorio.",
  user_exists: "Ese correo ya tiene cuenta. Usa «Nuevo enlace» en su fila.",
  own_account: "No puedes cambiar tu propia cuenta.",
  invalid_body: "Revisa los datos.",
  not_in_act: "El caso cambió. Vuelve a cargar la página.",
  not_found: "Esto no existe o ya no está. Revisa el enlace.",
  forbidden: "Tu rol no permite esta acción.",
};

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(ERRORS[code] ?? "No se pudo completar. Vuelve a intentar.");
  }
}

export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new RequestError(res.status, data.error ?? "");
  return data as T;
}

export const INVITE_PREFIX = "#clave=";
