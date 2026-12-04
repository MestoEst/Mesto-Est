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
