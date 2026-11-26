/** Временные границы с JavaScript-файлами, ещё не перенесёнными на TypeScript. */
interface MestoConfig {
  api?: boolean | Record<string, boolean | undefined>;
  base?: string;
  router?: boolean | 'hash';
}

interface Window {
  MESTO_CONFIG?: MestoConfig;
}

/** Поля состояния, которые используют перенесённые модули. */
declare var state: {
  user: MestoUser | null;
  authMode?: 'new' | 'login';
  gate: string;
  accepted: Partial<Record<string, unknown>>;
  bookings: MestoBooking[];
  incoming?: MestoBooking[];
  mine: MestoListing[];
  tab: string;
  edit: boolean;
  marks: MestoMark[];
  last: MestoMark | null;
  helped: number;
  sel: MestoZoneId;
  spot?: MestoSpotId | null;
  over?: Record<MestoSpotId, { busy: MestoOccupied; by: string; at: number }>;
};

declare function toast(message: string): void;
declare function refreshMap(): void;
declare function render(top?: boolean): void;

declare var ZS: MestoZone[];
declare var SPOT_DATA: {
  status: 'loading' | 'ready' | 'error';
  error: string;
};
declare var SPOTS: {
  setBay(zone: MestoZone, index: number, occupied: MestoOccupied, by: string): void;
};
declare var BONUS: { revoke(mark: MestoMark): void; card(): string };

/** Проверка структуры и публикация набора пока реализованы в data/mesto-data.js. */
declare function applyCanonical(data: unknown): void;
declare function defSel(): MestoZoneId;
declare function act(name: string, handler: (value: string | null, target: HTMLElement) => void): void;
declare var VIEWS: Record<string, () => string>;
declare function consentHtml(context: string, ids: string[]): string;
declare function consentCheck(context: string, ids: string[]): string;
declare function consentReset(context: string): void;
declare function listing(id: string): MestoListing | undefined;
declare function lname(item: MestoListing | undefined): string;
declare function parkName(item: MestoListing): string;
declare var STREETS: MestoStreet[];
declare function street(id: string): MestoStreet | undefined;
declare function zone(id: MestoZoneId): MestoZone | undefined;
