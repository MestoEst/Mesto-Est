/** Постоянные ID приходят с сервера и не вычисляются по индексу места. */
type MestoSpotId = string;
type MestoZoneId = string;
type MestoDayKind = 'wd' | 'we';
type MestoMarkKind = 'free' | 'busy';
type MestoOccupied = boolean | null;
type MestoPosition = [number, number, ...number[]];

interface MestoPolygon {
  type: 'Polygon';
  coordinates: MestoPosition[][];
}

interface MestoSpotProperties {
  id: MestoSpotId;
  code: MestoSpotId;
  zone: MestoZoneId;
  block: string;
  display_number: number;
  display_order: number;
  row_id: string;
  appearance: Record<string, unknown>;
  is_occupied: MestoOccupied;
  updated_at: string | null;
  usual_free_percent: number | null;
}

interface MestoSpotFeature {
  type: 'Feature';
  geometry: MestoPolygon;
  properties: MestoSpotProperties;
}

interface MestoCanonicalZone {
  id: MestoZoneId;
  name: string;
  display_number: number;
  display_order: number;
  street_id: string;
  street_name: string;
  appearance: Record<string, unknown>;
}

interface MestoCanonicalData {
  type: 'FeatureCollection';
  dataset: 'canonical-v1';
  zones: MestoCanonicalZone[];
  features: MestoSpotFeature[];
}

/** Проект контракта зон: используется только при включённых флагах zones/marks. */
type MestoUsualFree = Partial<Record<MestoDayKind, Array<number | null>>>;

interface MestoZoneForecastResponse {
  id: MestoZoneId;
  usual?: MestoUsualFree | null;
}

interface MestoZoneMarkResponse {
  id: number;
  zone: MestoZoneId;
  kind: MestoMarkKind;
  at: string;
}

/** Данные карты после проверки и преобразования ответа API. */
type MestoPoint = [number, number];
type MestoProfile = 'home' | 'park' | 'edge';
interface MestoBay {
  zone: MestoZoneId;
  displayOrder: number;
  rowId: string;
  appearance: Record<string, unknown>;
  geometry: MestoPolygon;
  poly: MestoPoint[];
  c: MestoPoint;
  usualFreePercent: number | null;
  num: number;
  id: MestoSpotId;
  isOccupied: MestoOccupied;
}

interface MestoZone {
  name: string;
  title: string;
  num: number;
  displayOrder: number;
  street: string;
  streetName: string;
  label: string;
  type: 'perimeter';
  bc: MestoPoint[];
  line: MestoPoint[];
  c: MestoPoint;
  spots: number;
  rl: Array<{seg: [MestoPoint, MestoPoint]; wd: number}>;
  rank: number[];
  profile: MestoProfile;
  j: number;
  id: MestoZoneId;
  bays: MestoBay[];
  usual?: MestoUsualFree | null;
}

interface MestoMarkBase {
  zone: MestoZoneId;
  kind: MestoMarkKind;
  hour: number;
  day: MestoDayKind;
  time: string;
  sid?: number;
  srv?: boolean;
  award?: number;
  bonusKey?: string;
}

interface MestoZoneMark extends MestoMarkBase {
  sp?: false;
}

interface MestoSpotMark extends MestoMarkBase {
  sp: true;
  spotId: MestoSpotId;
  spot?: number;
  prevBusy: MestoOccupied;
}

type MestoMark = MestoZoneMark | MestoSpotMark;

interface MestoServerMark extends MestoZoneMark {
  sid: number;
  srv: true;
}

interface MestoMarkEvent {
  mark?: MestoMark | null;
  gps?: { lat?: number; lng?: number; acc?: number } | null;
}

interface MestoBayMatch {
  z: MestoZone;
  b: MestoBay;
  k: number;
}

/** Эти свойства синхронно устанавливает api/zones.js при подключении. */
interface MestoZonesApi {
  spotPending: boolean;
  loadSpots(): Promise<void>;
  refreshStatuses(): Promise<void>;
}

interface MestoAmenity {
  id: string;
  ll: MestoPoint;
  status: 'free' | 'busy';
  name: string;
  fi: number;
}

interface MestoDistrict {
  zones: MestoZone[];
  accessible: MestoAmenity[];
  chargers: MestoAmenity[];
  listings: MestoListing[];
}
