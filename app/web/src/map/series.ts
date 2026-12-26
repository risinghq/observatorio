/** A series file the deployment has not built yet. */
export class Missing extends Error {}

export async function getSeries<T>(name: string): Promise<T> {
  const res = await fetch(`/api/v1/series/${name}`);
  if (res.status === 404) throw new Missing(name);
  if (!res.ok) throw new Error(name);
  return res.json() as Promise<T>;
}

const kept = new Map<string, Promise<unknown>>();

/** Fetches a file once for the whole visit. A failure is asked for again. */
export function keepSeries<T>(name: string): Promise<T> {
  const asked =
    kept.get(name) ??
    getSeries<T>(name).catch((err: unknown) => {
      kept.delete(name);
      throw err;
    });
  kept.set(name, asked);
  return asked as Promise<T>;
}
