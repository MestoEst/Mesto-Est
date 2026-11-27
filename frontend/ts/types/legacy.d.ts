/** Границы только с теми модулями, которые ещё остаются на JavaScript. */
interface MestoConfig {
  api?: boolean | Record<string, boolean | undefined>;
  base?: string;
  router?: boolean | 'hash';
}
interface Window { MESTO_CONFIG?: MestoConfig; }

declare var SPOTS: {
  setBay(zone: MestoZone, index: number, occupied: MestoOccupied, by: string): void;
  counts(zone: MestoZone): {free: number; busy: number};
  id(zone: MestoZone, index: number): string;
  confirmedFree(zone: MestoZone, index: number): boolean | null;
  strip(zone: MestoZone): string;
  spotRow(zone: MestoZone): string;
};
