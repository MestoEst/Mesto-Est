/** Настройки запуска приложения; все рабочие модули перенесены на TypeScript. */
interface MestoConfig {
  api?: boolean | Record<string, boolean | undefined>;
  base?: string;
  router?: boolean | 'hash';
  basemap?: MestoBasemap;
}
interface Window { MESTO_CONFIG?: MestoConfig; }
