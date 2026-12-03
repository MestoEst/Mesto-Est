type MestoRentalFormat = 'free' | 'hour' | 'day' | 'month';
type MestoPriceKey = 'hp' | 'dp' | 'mp';

/** Объявления и брони интерфейса: используются арендой, картой и аккаунтом. */
interface MestoBooking {
  fmt?: MestoRentalFormat;
  qty?: number;
  createdAt?: string;
  acceptedAt?: string;
  agreementAvailable?: boolean;
  sig?: string;
  id: string;
  listing: string;
  status: 'request' | 'confirmed' | 'declined';
  when: string;
  qtyText: string;
  total: number;
}

interface MestoListing {
  verified?: boolean;
  spotNum?: string;
  dateFrom?: string;
  timeFrom?: string | null;
  spotId?: MestoSpotId;
  bay?: number;
  num?: number;
  street?: string;
  owner?: string;
  rating?: string;
  rev?: number;
  hour?: number;
  day?: number;
  month?: number;
  free?: boolean;
  avail?: string[];
  walk?: number;
  cov?: boolean;
  ev?: boolean;
  id: string;
  zone: MestoZoneId;
  title: string;
  whenText: string;
  mine?: boolean;
}


interface MestoBookingDraft {
  id: string;
  fmt: MestoRentalFormat | '';
  qty: number;
  date: string;
  time: string;
  total: number;
  sig: string;
}

interface MestoOfferDraft {
  street: string;
  zone: MestoZoneId;
  spotId: MestoSpotId | null;
  spot: number;
  from: string | null;
  to: string | null;
  cm: { y: number; m: number };
  allDay: boolean;
  t1: string;
  t2: string;
  fmt: MestoRentalFormat;
  hp: string;
  dp: string;
  mp: string;
  ev: boolean;
  own: boolean;
}

interface MestoOwnedBay { z: MestoZone; b: MestoBay; }
interface MestoPublishOffer {
  spotId: MestoSpotId;
  zone: MestoZoneId;
  street: string;
  spot: number;
  from: string;
  to: string | null;
  allDay: boolean;
  t1: string;
  t2: string;
  free: boolean;
  hour: boolean;
  day: boolean;
  month: boolean;
  hp: string;
  dp: string;
  mp: string;
  ev: boolean;
  num: string;
}
interface MestoPublishEvent { listing: MestoListing; offer: MestoPublishOffer; done?: (ok: boolean) => void; }
interface MestoBookEvent {
  booking: MestoBooking;
  fmt: MestoRentalFormat;
  qty: number;
  date: string;
  time: string;
  signature: string;
  mailTo: string[];
  done?: (ok: boolean) => void;
}
interface MestoAnswerEvent { id: string; ok: boolean; }

/** Контракты существующего клиента. Маршруты включаются флагами после реализации Django API. */
interface MestoListingResponse {
  id: string | number;
  title: string;
  spot_id?: string;
  place_no?: number;
  street?: string;
  date_from?: string;
  time_from?: string | null;
  zone: string;
  owner?: string;
  rating?: string;
  reviews?: number;
  hour_price?: number | string | null;
  day_price?: number | string | null;
  month_price?: number | string | null;
  free?: boolean;
  when_text?: string;
  avail?: string[];
  walk?: number;
  covered?: boolean;
  ev?: boolean;
  mine?: boolean;
  verified?: boolean;
}
interface MestoBookingResponse {
  id: string | number;
  listing: string | number;
  fmt: MestoRentalFormat;
  qty: number;
  qty_text: string;
  when_text: string;
  total?: number | string | null;
  status: MestoBooking['status'];
  created_at?: string;
  accepted_at?: string;
  agreement_available?: boolean;
  signature?: string;
}
interface MestoBookingsResponse {
  mine?: MestoBookingResponse[];
  incoming?: MestoBookingResponse[];
}
interface MestoContractResponse { emailed?: boolean; }
