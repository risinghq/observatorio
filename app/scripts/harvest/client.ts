// What the harvest scripts share: the API token, the base URL, a fetch
// wrapper and a small pool. OBSERVATORIO_URL defaults to
// https://observatorio.rising.sh.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

// A subscription past its usage limit fails every call until the window
// resets. The run stops instead of spending its limit on failures.
export const MAX_FAILURE_STREAK = 5;
export const HALTED_EXIT = 2;

export function baseUrl(): string {
  return (
    process.env.OBSERVATORIO_URL ?? "https://observatorio.rising.sh"
  ).replace(/\/$/, "");
}

export async function readSecret(
  env: string,
  file: string,
): Promise<string | null> {
  if (process.env[env]) return process.env[env];
  try {
    const path = join(homedir(), ".config/observatorio", file);
    return (await readFile(path, "utf8")).trim();
  } catch {
    return null;
  }
}

export type HarvestApi = <T>(path: string, body?: unknown) => Promise<T>;

export function harvestApi(token: string | null): HarvestApi {
  const base = baseUrl();
  return async <T>(path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${base}/api/v1/harvest${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${text}`);
    return JSON.parse(text) as T;
  };
}

export async function pool<T>(
  items: T[],
  size: number,
  each: (item: T) => Promise<void>,
  halted: () => boolean,
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length && !halted()) await each(items[next++]!);
    }),
  );
}
