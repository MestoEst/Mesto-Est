/** Временные границы с JavaScript-файлами, ещё не перенесёнными на TypeScript. */
interface MestoConfig {
  api?: boolean | Record<string, boolean | undefined>;
  base?: string;
  router?: boolean | 'hash';
}

interface Window {
  MESTO_CONFIG?: MestoConfig;
}

/** Здесь описаны только поля, которые используют перенесённые API-модули. */
declare var state: {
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
declare function render(): void;

declare var ZS: MestoZone[];
declare var SPOT_DATA: {
  status: 'loading' | 'ready' | 'error';
  error: string;
};
declare var MAP: { reset?: () => void };
declare var SPOTS: {
  setBay(zone: MestoZone, index: number, occupied: MestoOccupied, by: string): void;
};
declare var BONUS: { revoke(mark: MestoMark): void };

/** Проверка структуры и публикация набора пока реализованы в data/mesto-data.js. */
declare function applyCanonical(data: unknown): void;
declare function defSel(): MestoZoneId;
declare function pad(value: number): string;
