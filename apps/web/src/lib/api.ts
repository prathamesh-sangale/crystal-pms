import type { ApiError } from '@pms/shared';
import type { ContainerDraft, ContainerDraftData, MockContainer, MockSurveyField, MockWorker, SectionKind } from './mockV2';

const TOKEN_KEY = 'pms-token';

/**
 * Some browsers block localStorage outright (private mode, file:// origins).
 * Falling back to memory keeps the session alive for the tab instead of
 * throwing on every read.
 */
const store = {
  memory: null as string | null,
  get(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY) ?? this.memory;
    } catch {
      return this.memory;
    }
  },
  set(value: string | null): void {
    this.memory = value;
    try {
      if (value === null) localStorage.removeItem(TOKEN_KEY);
      else localStorage.setItem(TOKEN_KEY, value);
    } catch {
      /* memory copy above is the fallback */
    }
  },
};

export const token = {
  get: (): string | null => store.get(),
  set: (value: string | null): void => store.set(value),
};

/** A failed request, carrying the field-level messages a form needs. */
export class RequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string>;
  readonly payload: Record<string, unknown>;

  constructor(status: number, body: Partial<ApiError> & Record<string, unknown>) {
    super(body.message ?? 'Something went wrong.');
    this.name = 'RequestError';
    this.status = status;
    this.code = body.error ?? 'request_failed';
    this.fields = (body.fields as Record<string, string>) ?? {};
    this.payload = body;
  }
}

let onUnauthorized: (() => void) | null = null;
/** Lets the auth provider clear its state when a token expires mid-session. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

interface RequestOptions {
  /** Skips the shared 401 side-effect (clearing the token, firing
   * onUnauthorized) for this one call. For a fire-and-forget request sent
   * right as the token is about to change (logout, signing back in before
   * it resolves) -- without this, a stale 401 arriving after a new session
   * has already started would wipe out that unrelated new session instead
   * of the one that actually sent this request. */
  silentAuth?: boolean;
}

/** The challenge from the latest email-code request, sent back with the code. */
let otpChallenge: string | null = null;

async function request<T>(path: string, init: RequestInit = {}, opts: RequestOptions = {}): Promise<T> {
  const headers = new Headers(init.headers);
  // A FormData body (the upload endpoint) needs the browser to set its own
  // multipart/form-data content-type, boundary included — setting it by
  // hand here would produce a body the server can't actually parse.
  if (init.body && !headers.has('content-type') && !(init.body instanceof FormData)) {
    headers.set('content-type', 'application/json');
  }
  const auth = token.get();
  if (auth) headers.set('authorization', `Bearer ${auth}`);

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    // A network failure is not the same as a rejected request, and the message
    // has to tell the difference or people retry the wrong thing.
    throw new RequestError(0, {
      error: 'offline',
      message: 'Could not reach the server. Check your connection and try again.',
    });
  }

  if (response.status === 204) return undefined as T;

  const body: unknown = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && !opts.silentAuth) {
      token.set(null);
      onUnauthorized?.();
    }
    throw new RequestError(response.status, body as Partial<ApiError>);
  }
  return body as T;
}

/** Fetches a photo's actual bytes, authenticated the same way `request()`
 * above does — separate from it because a photo response isn't JSON, and
 * because an `<img src>` can never carry an Authorization header itself (the
 * whole reason this proxy route exists over just linking straight to
 * Drive). Callers turn the result into an object URL and revoke it on
 * cleanup; this function doesn't manage that lifetime itself. */
async function fetchPhotoBlob(fileId: string): Promise<{ blob: Blob; fileName: string | null }> {
  const headers = new Headers();
  const auth = token.get();
  if (auth) headers.set('authorization', `Bearer ${auth}`);
  let response: Response;
  try {
    response = await fetch(`/api/v2/photos/${encodeURIComponent(fileId)}`, { headers });
  } catch {
    throw new RequestError(0, { error: 'offline', message: 'Could not reach the server. Check your connection and try again.' });
  }
  if (!response.ok) {
    if (response.status === 401) {
      token.set(null);
      onUnauthorized?.();
    }
    const body: unknown = await response.json().catch(() => ({}));
    throw new RequestError(response.status, body as Partial<ApiError>);
  }
  const rawName = response.headers.get('x-file-name');
  const fileName = rawName ? decodeURIComponent(rawName) : null;
  return { blob: await response.blob(), fileName };
}

/* ------------------------------------------------------------------------ */
/* Response shapes                                                           */
/* ------------------------------------------------------------------------ */

/** The six screens access management can grant/withhold — matches `nav.ts`'s
 * six real nav items one-to-one, and `apps/api/src/auth.ts`'s `SCREENS`. */
export type Screen = 'live' | 'yard' | 'workers' | 'dashboards' | 'hydra' | 'ims-stock';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'manager' | 'supervisor' | 'technician' | 'viewer';
  workerId: string | null;
  allowedScreens: Screen[];
}

/** One login account — what `/api/v2/users` manages. Never carries the
 * password hash; a login's own password is write-only from here on. */
export interface AccessUser {
  id: string;
  email: string;
  name: string;
  role: SessionUser['role'];
  workerId: string | null;
  allowedScreens: Screen[];
  /** The real lockout lever (apps/api's `active` column) -- false means this
   * login can no longer sign in at all, by any method, distinct from
   * deleting it outright (reversible, history-preserving). */
  active: boolean;
}

/* ------------------------------------------------------------------------ */
/* Endpoints                                                                 */
/* ------------------------------------------------------------------------ */

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: SessionUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  me: () => request<{ user: SessionUser }>('/api/auth/me'),

  /** Step 1 of email-code sign-in -- always resolves the same way whether
   * or not the email has an account, same as the server's own response. */
  requestOtp: async (email: string) => {
    const res = await request<{ ok: boolean; message: string; challenge?: string }>('/api/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    // The server's signed proof of which code it sent; returned on verify.
    otpChallenge = res.challenge ?? null;
    return res;
  },

  verifyOtp: (email: string, code: string) =>
    request<{ token: string; user: SessionUser }>('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code, challenge: otpChallenge ?? '' }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, { silentAuth: true }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ token: string; user: SessionUser }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  v2Workers: () => request<{ workers: MockWorker[] }>('/api/v2/workers'),

  v2CreateWorker: (worker: MockWorker) =>
    request<{ worker: MockWorker }>('/api/v2/workers', {
      method: 'POST',
      body: JSON.stringify(worker),
    }),

  v2UpdateWorker: (id: string, patch: Partial<Omit<MockWorker, 'id'>>) =>
    request<{ worker: MockWorker }>(`/api/v2/workers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  v2DeleteWorker: (id: string) =>
    request<void>(`/api/v2/workers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Access management — manager-only on the server regardless of what this
  // client sends; a non-manager calling these just gets a 403.
  v2Users: () => request<{ users: AccessUser[] }>('/api/v2/users'),

  v2CreateUser: (input: { id: string; email: string; password: string; name: string; role: AccessUser['role']; workerId: string | null; allowedScreens: Screen[] }) =>
    request<{ user: AccessUser }>('/api/v2/users', { method: 'POST', body: JSON.stringify(input) }),

  v2UpdateUser: (id: string, patch: Partial<{ name: string; role: AccessUser['role']; allowedScreens: Screen[]; password: string; active: boolean }>) =>
    request<{ user: AccessUser }>(`/api/v2/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),

  v2DeleteUser: (id: string) => request<void>(`/api/v2/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  v2Containers: () => request<{ containers: MockContainer[] }>('/api/v2/containers'),

  v2GateIn: (container: MockContainer) =>
    request<{ container: MockContainer }>('/api/v2/containers', {
      method: 'POST',
      body: JSON.stringify(container),
    }),

  v2PatchContainer: (id: string, patch: ContainerPatch) =>
    request<{ container: MockContainer }>(`/api/v2/containers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  v2RemoveContainer: (id: string) =>
    request<void>(`/api/v2/containers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  v2RunSurvey: (id: string, body: { outcome: 'ready' | 'needs-work'; fields: MockSurveyField[]; sections: Array<{ kind: SectionKind; tasks: MockContainer['sections'][number]['tasks'] }> }) =>
    request<{ container: MockContainer }>(`/api/v2/containers/${encodeURIComponent(id)}/survey`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  v2PatchTask: (containerId: string, kind: SectionKind, key: string, patch: TaskPatch) =>
    request<{ container: MockContainer }>(
      `/api/v2/containers/${encodeURIComponent(containerId)}/tasks/${encodeURIComponent(kind)}/${encodeURIComponent(key)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  v2AddTask: (containerId: string, kind: SectionKind, task: NewTaskInput) =>
    request<{ container: MockContainer }>(
      `/api/v2/containers/${encodeURIComponent(containerId)}/sections/${encodeURIComponent(kind)}/tasks`,
      { method: 'POST', body: JSON.stringify(task) }
    ),

  v2Drafts: () => request<{ drafts: ContainerDraft[] }>('/api/v2/drafts'),

  v2SaveDraft: (id: string, savedAt: string, data: ContainerDraftData) =>
    request<{ draft: ContainerDraft }>('/api/v2/drafts', {
      method: 'POST',
      body: JSON.stringify({ id, savedAt, data }),
    }),

  v2DiscardDraft: (id: string) => request<void>(`/api/v2/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Same /api/v2/drafts endpoint as v2SaveDraft above, deliberately typed
  // generically here rather than importing RunSurveyDialog's own
  // SurveyDraftData shape into this file -- this module only ever imports
  // from mockV2.ts, never a component, and the backend itself treats `data`
  // as opaque jsonb either way. Keyed by the container's own real id
  // (upserted server-side), not a generated one like v2SaveDraft's callers
  // use -- saving again for the same container replaces its last save.
  v2SaveSurveyDraft: (containerId: string, data: Record<string, unknown>) =>
    request<{ draft: ContainerDraft }>('/api/v2/drafts', {
      method: 'POST',
      body: JSON.stringify({ id: containerId, savedAt: new Date().toISOString(), data }),
    }),

  /** `category` picks which of the three Drive folders (Gate In / Gate Out /
   * Survey) this file lands in — 'other' (the default) for anything outside
   * those three real moments, e.g. Hydra's own file. `containerId`, when
   * given, nests it one level deeper inside that container's own subfolder
   * within its category. */
  v2Upload: (file: File, category: 'gate-in' | 'gate-out' | 'survey' | 'other' = 'other', containerId?: string) => {
    const form = new FormData();
    form.append('file', file, file.name);
    const params = new URLSearchParams({ category });
    if (containerId) params.set('containerId', containerId);
    return request<{ id: string; url: string }>(`/api/v2/uploads?${params}`, { method: 'POST', body: form });
  },

  v2PhotoBlob: (fileId: string) => fetchPhotoBlob(fileId),

  v2DeletePhoto: (fileId: string) => request<void>(`/api/v2/photos/${encodeURIComponent(fileId)}`, { method: 'DELETE' }),

  v2ExportToSheet: () =>
    request<{ ok: true; tabs: string[]; exportedAt: string }>('/api/v2/export-sheet', { method: 'POST' }),

  v2ImsLookup: (containerId: string) =>
    request<ImsLookupResult>(`/api/v2/ims-lookup?containerId=${encodeURIComponent(containerId)}`),

  v2ImsStock: (types?: string[], sizes?: string[]) => {
    const params = new URLSearchParams();
    if (types?.length) params.set('types', types.join(','));
    if (sizes?.length) params.set('sizes', sizes.join(','));
    const qs = params.toString();
    return request<{ items: ImsMatch[] }>(`/api/v2/ims-stock${qs ? `?${qs}` : ''}`);
  },

  /** Gate Out's order search against OMS (read-only on OMS's side). `q`
   * matches order numbers as typed ("64", "OR64", "or-64"); `containerId`
   * returns the open orders this container is allocated to. */
  v2OmsOrders: (q?: string, containerId?: string) => {
    const params = new URLSearchParams();
    if (q?.trim()) params.set('q', q.trim());
    if (containerId?.trim()) params.set('containerId', containerId.trim());
    return request<OmsOrdersResult>(`/api/v2/oms/orders?${params}`);
  },

  /** The IMS-based Gate In / Gate Out rule (reads IMS only). `enabled: false`
   * means the rules are switched off and the gate behaves as before. */
  v2GateCheck: (kind: 'in' | 'out', containerId: string, typeCode?: string, extra?: { orderNumber?: string; doNumber?: string; arrival?: 'new' | 'offlease' }) => {
    const params = new URLSearchParams({ kind, containerId });
    if (typeCode) params.set('typeCode', typeCode);
    if (extra?.orderNumber?.trim()) params.set('orderNumber', extra.orderNumber.trim());
    if (extra?.doNumber?.trim()) params.set('doNumber', extra.doNumber.trim());
    if (extra?.arrival) params.set('arrival', extra.arrival);
    return request<GateCheckResult>(`/api/v2/gate-check?${params}`);
  },

  /** Runs the next steps of copying one gate entry into the legacy portal's
   * sheets. `enabled: false` means the sync is switched off. */
  v2LegacySync: (containerId: string, kind: 'in' | 'out') =>
    request<{ enabled: boolean; state: { done: boolean } | null }>(`/api/v2/containers/${encodeURIComponent(containerId)}/legacy-sync`, {
      method: 'POST',
      body: JSON.stringify({ kind }),
    }),

  /** Mirrors new old-portal entries into PMS and resumes unfinished syncs. */
  v2LegacyCatchUp: () =>
    request<{ enabled: boolean; throttled?: boolean; created?: string[]; gatedOut?: string[]; resumed?: number }>('/api/v2/legacy-sync/catch-up', {
      method: 'POST',
      body: '{}',
    }),

  v2PowerStatus: () => request<{ isDown: boolean; changedAt: string }>('/api/v2/power-status'),

  v2SetPowerStatus: (isDown: boolean) =>
    request<{ isDown: boolean; changedAt: string }>('/api/v2/power-status', {
      method: 'POST',
      body: JSON.stringify({ isDown }),
    }),

  hydraMovements: () => request<{ movements: HydraMovement[] }>('/api/v2/hydra'),

  hydraCreateMovement: (input: HydraMovementInput) =>
    request<{ movement: HydraMovement }>('/api/v2/hydra', { method: 'POST', body: JSON.stringify(input) }),
};

/** One row from the IMS's own container data — read-only, never written
 * back to. `suggestedTypeCode`/`suggestedSize` are this depot's own
 * Type/Size dropdown values the server could confidently map IMS's own
 * (messier, inconsistent) values onto; `null` means no confident mapping,
 * so the admin picks manually instead of a guess being forced on them. */
export interface ImsMatch {
  containerId: string;
  imsType: string;
  imsSize: string;
  depot: string;
  status: string;
  grade: string;
  location: string;
  yom: string;
  reeferUnit: string;
  suggestedTypeCode: string | null;
  suggestedSize: string | null;
}

/** One OMS order, as Gate Out's order search shows it. */
export interface OmsOrder {
  ref: string;
  /** OMS's own lifecycle status, e.g. "active", "delivered". */
  status: string | null;
  /** OMS's own value, verbatim (free text; can be null). */
  transactionType: string | null;
  /** This app's grouping of it, for the Order Type dropdown. */
  orderType: 'Lease' | 'Sale' | 'AMC' | 'Other';
  product: string | null;
  stage: string | null;
  quantity: number | null;
  deliveredQty: number | null;
  /** Allocated container numbers, uppercase without spaces; often empty. */
  containers: string[];
}

export interface OmsOrdersResult {
  /** False when PMS isn't set up with an OMS key: the form keeps a plain Order Number box. */
  enabled: boolean;
  /** False when OMS couldn't be reached right now. */
  available: boolean;
  orders: OmsOrder[];
  forContainer: OmsOrder[];
}

/** The Delivery Order rule's verdict, apart from the IMS one because only
 * this one can be overridden (by an Admin, with a reason). */
export interface DoCheck {
  /** False when the rule has nothing to say: a gate-in that isn't off-lease. */
  applies: boolean;
  ok: boolean;
  reason: string | null;
  warnings: string[];
  /** The DO to record: OMS's number at Gate Out, the typed one at Gate In. */
  doNumber: string | null;
  /** Gate In only, and only when no arrival was sent: whether IMS shows the container as off-lease (null = IMS wasn't asked or couldn't say). */
  offlease: boolean | null;
}

export interface GateCheckResult {
  /** The IMS-based rules are on. */
  enabled: boolean;
  /** The Delivery Order rules are on. */
  doRules?: boolean;
  allowed: boolean;
  reason: string | null;
  warnings: string[];
  doCheck?: DoCheck | null;
}

export interface ImsLookupResult {
  /** Candidates at our own yard only — the only ones ever offered for pre-fill. */
  matches: ImsMatch[];
  /** The same number found at a different depot — never pre-filled, shown as a note instead. */
  elsewhere: ImsMatch[];
}

/** A Hydra movement log entry — standalone, independent of the readiness
 * workflow's own container records. Append-only: there's no edit/delete. */
export interface HydraMovement {
  id: string;
  movementDate: string;
  containerNo: string;
  type: string;
  size: string;
  movementType: 'Loading' | 'Unloading' | 'Shifting';
  /** Null for Shifting — the form disables and clears this field then. */
  direction: 'IN' | 'OUT' | null;
  fileId: string | null;
  fileUrl: string | null;
  loggedBy: string | null;
  createdAt: string;
}

export type HydraMovementInput = Pick<
  HydraMovement,
  'movementDate' | 'containerNo' | 'type' | 'size' | 'movementType' | 'direction' | 'fileId' | 'fileUrl'
>;

type ContainerPatch = Partial<
  Pick<MockContainer, 'typeCode' | 'size' | 'color' | 'priority' | 'currentSite' | 'readyAt' | 'readyPhotoUrls' | 'departedAt' | 'gateOut'>
>;
type TaskPatch = Partial<
  Pick<MockContainer['sections'][number]['tasks'][number], 'workerId' | 'state' | 'startedAt' | 'elapsedSec' | 'completedAt' | 'site' | 'scheduledFor'>
>;

export interface NewTaskInput {
  key: string;
  label: string;
  workerId: string | null;
  site: string | null;
  ownerType?: string;
  scheduledFor?: string | null;
}

