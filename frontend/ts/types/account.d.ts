/** Данные аккаунта и владельца: ответы Django и состояние интерфейса. */
type MestoOwnerStatus = 'none' | 'draft' | 'pending' | 'verified' | 'rejected';
type MestoOwnerDocumentKind = 'title' | 'tp' | 'other';
type MestoOwnerContext = 'signup' | 'account';

interface MestoOwnerDocumentResponse {
  id: number;
  kind: MestoOwnerDocumentKind;
  name: string;
  size: number;
}

interface MestoOwnerResponse {
  is_owner?: boolean;
  parking?: string;
  addr?: string;
  place?: string;
  status?: MestoOwnerStatus;
  submitted_at?: string;
  reject_reason?: string;
  documents?: MestoOwnerDocumentResponse[];
}

interface MestoOwnerDocument {
  id: string;
  sid?: number;
  kind: MestoOwnerDocumentKind;
  name: string;
  size: number;
  file?: File;
}

interface MestoOwner {
  on: boolean;
  parking: string;
  addr: string;
  place: string;
  docs: MestoOwnerDocument[];
  status: MestoOwnerStatus;
  sentAt: string;
  reason: string;
  spotId?: MestoSpotId | null;
}

interface MestoOwnerDocumentDescription {
  k: MestoOwnerDocumentKind;
  name: string;
  hint: string;
  need: boolean;
}

interface MestoPassportResponse {
  pid_masked?: string | null;
  passport_masked?: string | null;
}

interface MestoUserResponse extends MestoPassportResponse {
  id: number;
  name: string;
  surname: string;
  patronymic?: string;
  phone: string;
  email: string;
  passport_set?: boolean;
  owner?: MestoOwnerResponse | null;
}

interface MestoUser {
  id?: number;
  name: string;
  surname: string;
  patr: string;
  phone: string;
  email: string;
  pid: string | null;
  passport: string | null;
  owner?: MestoOwner | null;
}

interface MestoSignupFields {
  name: string;
  surname: string;
  patr: string;
  phone: string;
  email: string;
  password: string;
}

interface MestoResponseMappers {
  owner?: (data?: MestoOwnerResponse | null) => MestoOwner;
  [key: string]: unknown;
}

interface MestoOwnerEvent { owner: MestoOwner; }
interface MestoOwnerDocumentEvent extends MestoOwnerEvent { doc: MestoOwnerDocument; }
interface MestoOwnerDocumentRemoveEvent extends MestoOwnerEvent { doc?: MestoOwnerDocument; id: string | null; }
interface MestoSignupEvent { user: MestoUser; password: string; }
interface MestoLoginEvent { email: string; password: string; }
interface MestoPassportEvent { pid: string; passport: string; }

/** Пока описаны только поля бронирований и объявлений, которые читает аккаунт. */
interface MestoBooking {
  id: string;
  listing: string;
  status: 'request' | 'confirmed' | 'declined';
  when: string;
  qtyText: string;
  total: number;
}

interface MestoListing {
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

interface MestoStreet {
  spots: number;
  bc: MestoPoint[];
  c: MestoPoint;
  id: string;
  name: string;
  zones: MestoZoneId[];
}
