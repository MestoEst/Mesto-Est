export const tabs = [
  { name: 'index', label: 'Карта', icon: 'pin' },
  { name: 'rent', label: 'Аренда', icon: 'cal' },
  { name: 'offer', label: 'Сдать', icon: 'plus' },
  { name: 'account', label: 'Аккаунт', icon: 'user' },
] as const;
export type TabIconName = (typeof tabs)[number]['icon'];
export function tabFor(name: string) {
  return tabs.find(tab => tab.name === name);
}

export type TabName = (typeof tabs)[number]['name'];
export function nativeTabPath(tab: TabName): '/' | '/rent' | '/offer' | '/account' {
  return tab === 'index' ? '/' : `/${tab}`;
}
export function tabFromPath(path: string): TabName {
  const normalized = path.replace(/\/$/, '');
  return normalized === '/rent' ? 'rent' : normalized === '/offer' ? 'offer' : normalized === '/account' ? 'account' : 'index';
}
