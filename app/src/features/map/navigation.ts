import { spotsUrl } from '../../api/spots';
import type { TabName } from '../../tabs';

const legacyPaths: Record<TabName, string> = {
  index: '/map', rent: '/rent', offer: '/offer', account: '/account',
};

export function legacyPageUrl(base: string | undefined, tab: TabName, attempt?: number): string {
  const api = new URL(spotsUrl(base));
  const page = new URL(legacyPaths[tab], api.origin);
  page.searchParams.set('mobile', '1');
  if (tab === 'index') page.searchParams.set('map', 'flat');
  if (attempt !== undefined) {
    if (!Number.isSafeInteger(attempt) || attempt < 1) throw new Error('Некорректная попытка навигации');
    page.searchParams.set('nav', String(attempt));
  }
  return page.toString();
}

export function parkingMapUrl(base: string | undefined): string {
  return legacyPageUrl(base, 'index');
}

// Only the explicitly supported legacy pages of the configured HTTPS server.
// This is a navigation policy, not a substitute for Django authorization.
export function legacyPageTab(candidate: string, initialUrl: string): TabName | null {
  try {
    const next = new URL(candidate);
    const initial = new URL(initialUrl);
    if (initial.protocol !== 'https:' || next.protocol !== 'https:' ||
        next.origin !== initial.origin || next.username || next.password) return null;
    const path = next.pathname.replace(/\/$/, '');
    // The existing server-rendered agreement is a separate document, with its own
    // access checks. It is not part of the legacy application shell.
    if (/^\/bookings\/[1-9]\d*\/agreement$/.test(path)) {
      return next.search ? null : 'account';
    }
    if (next.searchParams.getAll('mobile').length !== 1 || next.searchParams.get('mobile') !== '1') return null;
    for (const [key, value] of next.searchParams) {
      if (key === 'nav') {
        if (!/^[1-9]\d{0,15}$/.test(value) || !Number.isSafeInteger(Number(value))) return null;
      } else if (key !== 'mobile' && (key !== 'map' || !['flat', 'soft', 'osm'].includes(value))) return null;
    }
    if (next.searchParams.getAll('map').length > 1 || next.searchParams.getAll('nav').length > 1) return null;
    if (path === '/map') return 'index';
    if (path === '/rent') return 'rent';
    if (path === '/offer') return 'offer';
    if (['/account', '/login', '/register'].includes(path) || /^\/docs\/(terms|offer|privacy|contract)$/.test(path)) return 'account';
    return null;
  } catch { return null; }
}

export function allowLegacyNavigation(candidate: string, initialUrl: string): boolean {
  return legacyPageTab(candidate, initialUrl) !== null;
}

export function routeFromMessage(data: string, eventUrl: string, initialUrl: string): TabName | null {
  if (typeof data !== 'string' || data.length > 512 || !isCurrentNavigation(eventUrl, initialUrl, true)) return null;
  try {
    const message = JSON.parse(data);
    if (!message || typeof message !== 'object' || Object.keys(message).length !== 2 ||
        message.kind !== 'mesto-route' || typeof message.path !== 'string' ||
        !message.path.startsWith('/') || message.path.startsWith('//')) return null;
    const target = new URL(message.path, initialUrl).toString();
    return isCurrentNavigation(target, initialUrl, true) ? legacyPageTab(target, initialUrl) : null;
  } catch { return null; }
}

// A non-secret attempt number travels with the embedded SPA URL. History API
// preserves the query, so callbacks from superseded full-page loads can be ignored.
// Agreements use separate, existing server URLs without the marker. Accept these
// only outside a pending native navigation; authorization remains with Django.
export function isCurrentNavigation(candidate: string, initialUrl: string, allowAgreement = false): boolean {
  if (!allowLegacyNavigation(candidate, initialUrl)) return false;
  const next = new URL(candidate);
  const initial = new URL(initialUrl);
  if (/^\/bookings\/[1-9]\d*\/agreement\/?$/.test(next.pathname)) return allowAgreement;
  return next.searchParams.get('nav') === initial.searchParams.get('nav');
}

// Read-only routing bridge: no identity, cookies, tokens, passwords or native actions.
// The legacy application uses History API, including redirects to login inside a page.
export function routeBridge(initialUrl: string): string {
  const origin = JSON.stringify(new URL(initialUrl).origin);
  return `(function(){
    if(window.top!==window||location.origin!==${origin})return;
    function report(){try{window.ReactNativeWebView.postMessage(JSON.stringify({kind:'mesto-route',path:location.pathname+location.search}));}catch(e){}}
    if(!window.__mestoRouteBridge){
      window.__mestoRouteBridge=true;
      ['pushState','replaceState'].forEach(function(method){
        var original=history[method];
        history[method]=function(){var result=original.apply(this,arguments);report();return result;};
      });
      window.addEventListener('popstate',report);
    }
    report();
  })(); true;`;
}

export function canFinishNavigation(pending: TabName | null, actual: TabName): boolean {
  return pending === null || pending === actual || (pending === 'offer' && actual === 'account');
}
