/** Временные границы с JavaScript-файлами, ещё не перенесёнными на TypeScript. */
interface MestoConfig {
  api?: boolean | Record<string, boolean | undefined>;
  base?: string;
  router?: boolean | 'hash';
}

interface Window {
  MESTO_CONFIG?: MestoConfig;
}

/** Здесь описаны только поля, которые читает API-клиент. */
declare var state: {
  tab: string;
  edit: boolean;
};

declare function toast(message: string): void;
declare function refreshMap(): void;
declare function render(): void;
