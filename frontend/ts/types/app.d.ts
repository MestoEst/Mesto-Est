/** Состояние приложения и границы обработчиков ядра. */
type MestoTab = 'map' | 'rent' | 'offer' | 'account' | 'docs';
type MestoTheme = 'light' | 'dark';
interface MestoForecast { day: MestoDayKind; hour: number; }
interface MestoAppState {
  pick?: 'offer' | 'owner' | null;
  cons?: Record<string, Record<string, boolean>>;
  tab: MestoTab;
  fc: MestoForecast;
  mapFc: boolean;
  layer: string;
  sel: MestoZoneId;
  theme: MestoTheme;
  sheetMore: boolean;
  look: string;
  edit: boolean;
  tool: string;
  kind: string;
  snap: boolean;
  draft: unknown;
  gps: {lat: number; lng: number; acc: number} | null;
  here: boolean;
  marks: MestoMark[];
  last: MestoMark | null;
  user: MestoUser | null;
  bookings: MestoBooking[];
  mine: MestoListing[];
  incoming?: MestoBooking[];
  when: string;
  fCov: boolean;
  fEv: boolean;
  fFree: boolean;
  zoneFilter: string;
  helped: number;
  nextId: number;
  gate: string;
  sheetMin: boolean;
  authMode: 'new' | 'login';
  doc: string;
  accepted: Partial<Record<string, unknown>>;
  spot?: MestoSpotId | null;
  over?: Record<MestoSpotId, {busy: MestoOccupied; by: string; at: number}>;
}
type MestoAction = (value: string | null, target: HTMLElement) => void;
type MestoFormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type MestoChangeHandler = (target: MestoFormControl, event: Event) => void;
type MestoInputHandler = (value: string, event: Event) => void;
