import { spotsUrl } from '../../api/spots';

// The legacy map is served by Django; it does not need a native JS bridge.
export function parkingMapUrl(base: string | undefined): string {
  const api = new URL(spotsUrl(base));
  return new URL('/map?map=flat', api.origin).toString();
}

export function allowMapNavigation(candidate: string, initialUrl: string): boolean {
  try {
    const next = new URL(candidate);
    const initial = new URL(initialUrl);
    return initial.protocol === 'https:' && next.protocol === 'https:' &&
      next.origin === initial.origin && !next.username && !next.password &&
      (next.pathname === '/map' || next.pathname === '/map/');
  } catch { return false; }
}
