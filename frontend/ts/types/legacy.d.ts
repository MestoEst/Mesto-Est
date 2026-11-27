/** Границы только с теми модулями, которые ещё остаются на JavaScript. */
interface MestoConfig {
  api?: boolean | Record<string, boolean | undefined>;
  base?: string;
  router?: boolean | 'hash';
}
interface Window { MESTO_CONFIG?: MestoConfig; }

declare function refreshMap(): void;
declare function mapAttachOrPlaceholder(): void;
declare var SPOTS: {
  setBay(zone: MestoZone, index: number, occupied: MestoOccupied, by: string): void;
  counts(zone: MestoZone): {free: number; busy: number};
};
declare var BONUS: { revoke(mark: MestoMark): void; card(): string };
declare var DOCS: Record<string, [string, string[]] | undefined>;
declare function consentHtml(context: string, ids: string[]): string;
declare function consentCheck(context: string, ids: string[]): string;
declare function consentReset(context: string): void;
declare function lname(item: MestoListing | undefined): string;
