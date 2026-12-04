export interface ParkingSummary {
  dataset: string;
  places: number;
  zones: number;
  observedFree: number;
  observedOccupied: number;
  unknown: number;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Некорректный ответ API');
  }
  return value as Record<string, unknown>;
}

export function summarizeSpots(value: unknown): ParkingSummary {
  const data = record(value);
  if (data.type !== 'FeatureCollection' || typeof data.dataset !== 'string' ||
      !Array.isArray(data.features) || !Array.isArray(data.zones)) {
    throw new Error('Некорректный формат парковочных данных');
  }
  const result: ParkingSummary = { dataset: data.dataset, places: 0, zones: data.zones.length,
    observedFree: 0, observedOccupied: 0, unknown: 0 };
  const ids = new Set<string>();
  for (const raw of data.features) {
    const feature = record(raw);
    const p = record(feature.properties);
    if (feature.type !== 'Feature' || typeof p.id !== 'string' || !p.id || ids.has(p.id) ||
        typeof p.is_occupied !== 'boolean') throw new Error('Некорректное парковочное место');
    ids.add(p.id);
    result.places++;
    if (typeof p.updated_at !== 'string' || !Number.isFinite(Date.parse(p.updated_at))) result.unknown++;
    else if (p.is_occupied) result.observedOccupied++;
    else result.observedFree++;
  }
  return result;
}

export function spotsUrl(raw: string | undefined): string {
  if (!raw) throw new Error('Укажите HTTPS-адрес тестового Django API в .env');
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Некорректный адрес Django API'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/' || url.hostname === 'example.invalid') {
    throw new Error('Укажите HTTPS-адрес тестового Django API без пути или учётных данных');
  }
  return new URL('/api/spots/', url.origin).toString();
}

export async function fetchParkingSummary(base: string | undefined, signal: AbortSignal): Promise<ParkingSummary> {
  const response = await fetch(spotsUrl(base), { headers: { Accept: 'application/json' },
    credentials: 'omit', signal, redirect: 'error' });
  if (!response.ok) throw new Error(`Django API: HTTP ${response.status}`);
  return summarizeSpots(await response.json());
}
