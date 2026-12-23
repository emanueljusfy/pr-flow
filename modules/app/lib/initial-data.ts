/**
 * Runs a server-side read used to seed a page's first render. Any failure (cache not
 * ready, DB unavailable) resolves to `null` so the client component falls back to its
 * own fetch instead of crashing the route.
 *
 * The value is round-tripped through JSON so the client receives exactly what the
 * matching API route would have returned (e.g. dates as ISO strings).
 */
export async function loadInitialData<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    const value = await read();
    return value === undefined ? null : (JSON.parse(JSON.stringify(value)) as T);
  } catch {
    return null;
  }
}
