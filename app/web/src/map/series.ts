/** A series file the deployment has not built yet. */
export class Missing extends Error {}

export async function getSeries<T>(name: string): Promise<T> {
  const res = await fetch(`/api/v1/series/${name}`);
  if (res.status === 404) throw new Missing(name);
  if (!res.ok) throw new Error(name);
  return res.json() as Promise<T>;
}
