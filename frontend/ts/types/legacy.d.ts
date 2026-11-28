/** Границы только с теми модулями, которые ещё остаются на JavaScript. */
interface MestoConfig {
  api?: boolean | Record<string, boolean | undefined>;
  base?: string;
  router?: boolean | 'hash';
}
interface Window { MESTO_CONFIG?: MestoConfig; }

