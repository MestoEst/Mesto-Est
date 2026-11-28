/** Координаты Leaflet — [широта, долгота], исходная геометрия — [долгота, широта]. */
interface MestoSpotGeometry {
  ll: L.LatLngTuple;
  rot: number;
  u: number;
  v: number;
  slot: MestoPoint[];
  wid: number;
  len: number;
}
interface MestoNumberMarker extends L.Marker { _st?: string; _z?: number; }
interface MestoSpotStripOptions { act?: string; sel?: string | null; id?: string; rent?: boolean; }
interface MestoMapColors { lime: string; slot: string; zlo: string; ink: string; asph: string; }

interface MestoMapApi {
  attach?: () => void;
  reset?: () => void;
  draw?: () => void;
  locate?: (auto?: boolean) => void;
  focusZone?: (id: string) => void;
  focusStreet?: (id: string) => void;
  focusSpot?: (zoneId: string, spotId?: string | null) => void;
  onLayer?: (layer?: string) => void;
  map?: () => L.Map | null;
  editHtml?: () => string;
}
type MestoBasemap = 'soft' | 'osm' | 'flat';
