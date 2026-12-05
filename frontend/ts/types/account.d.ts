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
  spot_id?: MestoSpotId | null;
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
  identity_verified?: boolean;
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
  identityVerified?: boolean;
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
interface MestoOwnerDocumentEvent extends MestoOwnerEvent { doc: MestoOwnerDocument; replaced?: MestoOwnerDocument[]; }
interface MestoOwnerDocumentRemoveEvent extends MestoOwnerEvent { doc?: MestoOwnerDocument; id: string | null; }
interface MestoSignupEvent { user: MestoUser; password: string; }
interface MestoLoginEvent { email: string; password: string; }
interface MestoPassportEvent { pid: string; passport: string; }

interface MestoStreet {
  spots: number;
  bc: MestoPoint[];
  c: MestoPoint;
  id: string;
  name: string;
  zones: MestoZoneId[];
}
