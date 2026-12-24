import type { CatalogRecord } from './catalog';

/** The simulator prefers the Python API but also runs from the exported static files alone. */
const API = import.meta.env.VITE_API_URL ?? '';
const LOG_KEY = 'universe.visited';
let online = false;

async function get<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error(`${url}: ${response.status}`);
  return response.json() as Promise<T>;
}

export async function loadCatalog(): Promise<CatalogRecord> {
  if (import.meta.env.VITE_STATIC !== '1') {
    try {
      const catalog = await get<CatalogRecord>(`${API}/api/catalog`);
      online = true;
      return catalog;
    } catch {
      // No API running: fall through to the bundled copy.
    }
  }
  const response = await fetch('data/catalog.json');
  if (!response.ok) throw new Error('The universe catalogue could not be loaded.');
  return response.json() as Promise<CatalogRecord>;
}

export async function loadFloats(name: string): Promise<Float32Array> {
  const response = await fetch(`data/${name}.bin`);
  if (!response.ok) throw new Error(`${name} could not be loaded.`);
  return new Float32Array(await response.arrayBuffer());
}

function localVisits(): string[] {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

export async function loadVisits(): Promise<string[]> {
  if (!online) return localVisits();
  try {
    const entries = await get<{ body_id: string }[]>(`${API}/api/log?limit=500`);
    return [...new Set(entries.map((e) => e.body_id))];
  } catch {
    return localVisits();
  }
}

export function recordVisit(bodyId: string, distanceLy: number): void {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify([...new Set([...localVisits(), bodyId])]));
  } catch {
    // Storage can be blocked; the log is a convenience.
  }
  if (!online) return;
  void fetch(`${API}/api/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body_id: bodyId, distance_ly: distanceLy }),
  }).catch(() => undefined);
}
