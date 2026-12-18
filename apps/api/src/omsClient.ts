import { env } from './env.js';
import type { DoLookup } from './gateRules.js';
import { dedupeOrders, isStillOpenDelivered, refKey, toOmsOrder, type OmsOrder, type OmsOrderRaw } from './omsOrderSearch.js';

/**
 * Read-only client for OMS's public API (`GET /api/v1/orders`,
 * `GET /api/v1/orders/:ref`), used by Gate Out's order-number search.
 * PMS never writes anything to OMS: the key itself only has the `orders`
 * realm with `read:core` scope.
 *
 * Load on OMS is kept tiny on purpose:
 *  - the combined open-order list is cached for 5 minutes, and only refreshed
 *    when someone actually uses the lookup (no background polling);
 *  - every page request sends back the ETag OMS gave last time, so an
 *    unchanged page comes back as a bodiless 304;
 *  - one round is 1 page of `active` + about 5 pages of `delivered` at 200
 *    each, against a 600/minute limit on this key.
 * OMS's own data behind this endpoint is a snapshot it refreshes about
 * hourly, so a shorter cache here would gain nothing.
 */

const CACHE_TTL_MS = 5 * 60 * 1000;
const PAGE_LIMIT = 200;
/** Safety cap: 20 pages x 200 = 4,000 orders per bucket, far above today's ~900. */
const MAX_PAGES = 20;
const TIMEOUT_MS = 10_000;

interface PageCacheEntry {
  etag: string;
  data: OmsOrderRaw[];
  total: number;
}

interface OmsListBody {
  data?: unknown;
  page?: { total?: number };
}

const pageCache = new Map<string, PageCacheEntry>();
let listCache: { orders: OmsOrder[]; fetchedAt: number } | null = null;
let inFlight: Promise<OmsOrder[]> | null = null;

export function omsConfigured(): boolean {
  return Boolean(env.OMS_API_URL && env.OMS_API_KEY);
}

function isRawOrder(value: unknown): value is OmsOrderRaw {
  return typeof value === 'object' && value !== null && typeof (value as { ref?: unknown }).ref === 'string';
}

async function omsGet(path: string, etag?: string): Promise<Response> {
  const headers: Record<string, string> = { 'X-API-Key': env.OMS_API_KEY ?? '', accept: 'application/json' };
  if (etag) headers['If-None-Match'] = etag;
  const base = (env.OMS_API_URL ?? '').replace(/\/+$/, '');
  return fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

async function fetchBucket(bucket: 'active' | 'delivered'): Promise<OmsOrderRaw[]> {
  const all: OmsOrderRaw[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * PAGE_LIMIT;
    const key = `${bucket}:${offset}`;
    const cached = pageCache.get(key);
    const res = await omsGet(`/api/v1/orders?status=${bucket}&limit=${PAGE_LIMIT}&offset=${offset}`, cached?.etag);

    let entry: PageCacheEntry;
    if (res.status === 304 && cached) {
      entry = cached;
    } else if (res.ok) {
      const body = (await res.json()) as OmsListBody;
      const data = Array.isArray(body.data) ? body.data.filter(isRawOrder) : [];
      entry = { etag: res.headers.get('etag') ?? '', data, total: body.page?.total ?? data.length };
      if (entry.etag) pageCache.set(key, entry);
    } else {
      throw new Error(`OMS answered ${res.status} for the ${bucket} order list.`);
    }

    all.push(...entry.data);
    if (entry.data.length === 0 || offset + entry.data.length >= entry.total) break;
  }
  return all;
}

/**
 * Every order a container could be leaving on: all `active` orders, plus
 * `delivered` ones that still have units left to go (an order moves to
 * delivered at its first proof of delivery). On an OMS failure the last
 * good list is returned if there is one; otherwise the error is thrown.
 */
export async function getOpenOrders(): Promise<OmsOrder[]> {
  if (!omsConfigured()) return [];
  if (listCache && Date.now() - listCache.fetchedAt < CACHE_TTL_MS) return listCache.orders;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const [active, delivered] = await Promise.all([fetchBucket('active'), fetchBucket('delivered')]);
      const orders = dedupeOrders([
        ...active.map(toOmsOrder),
        ...delivered.map(toOmsOrder).filter(isStillOpenDelivered),
      ]);
      listCache = { orders, fetchedAt: Date.now() };
      return orders;
    } catch (err) {
      if (listCache) return listCache.orders;
      throw err;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** One order by its exact number (any bucket), or null when OMS doesn't have it. */
export async function getOrder(ref: string): Promise<OmsOrder | null> {
  if (!omsConfigured()) return null;
  const res = await omsGet(`/api/v1/orders/${encodeURIComponent(ref)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OMS answered ${res.status} for order ${ref}.`);
  const body = (await res.json()) as { data?: unknown };
  return isRawOrder(body.data) ? toOmsOrder(body.data) : null;
}

// ------------------------------------------------------------ delivery orders

/**
 * Gate Out's DO rule (gateRules.ts) needs each order's DO number, which OMS
 * only puts in its `/api/v1/fulfillment` list (realm `fulfillment`, ACTIVE orders
 * only; the `/orders` list has no DO field), so the key needs that realm in
 * addition to `orders`. Cached 5 minutes with ETags, like the order list.
 * A key without the realm answers 403, and an order that isn't active isn't in
 * the list at all: both come back as 'unknown', which the rule treats as a
 * warning, never a block.
 */
interface FulfillmentRaw {
  ref: string;
  doNumber?: string | null;
}

let doCache: { byRef: Map<string, string | null>; fetchedAt: number } | null = null;
let doInFlight: Promise<Map<string, string | null>> | null = null;

async function fetchFulfillmentDos(): Promise<Map<string, string | null>> {
  const byRef = new Map<string, string | null>();
  let hidden = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * PAGE_LIMIT;
    const key = `fulfillment:${offset}`;
    const cached = pageCache.get(key);
    const res = await omsGet(`/api/v1/fulfillment?limit=${PAGE_LIMIT}&offset=${offset}`, cached?.etag);

    let entry: PageCacheEntry;
    if (res.status === 304 && cached) {
      entry = cached;
    } else if (res.ok) {
      const body = (await res.json()) as OmsListBody;
      const data = Array.isArray(body.data) ? body.data.filter(isRawOrder) : [];
      entry = { etag: res.headers.get('etag') ?? '', data, total: body.page?.total ?? data.length };
      if (entry.etag) pageCache.set(key, entry);
    } else {
      throw new Error(res.status === 403 ? 'the OMS key does not have the fulfillment realm' : `OMS answered ${res.status} for the fulfillment list`);
    }

    for (const raw of entry.data as FulfillmentRaw[]) {
      // OMS leaves out a field the key isn't allowed to see instead of erroring,
      // so an absent doNumber is "can't tell", never "no DO".
      if (!('doNumber' in raw)) {
        hidden++;
        continue;
      }
      const doNumber = typeof raw.doNumber === 'string' ? raw.doNumber.trim() : '';
      byRef.set(refKey(raw.ref), doNumber || null);
    }
    if (entry.data.length === 0 || offset + entry.data.length >= entry.total) break;
  }
  if (hidden > 0 && byRef.size === 0) throw new Error('the OMS key is not allowed to see DO numbers');
  return byRef;
}

async function getFulfillmentDos(): Promise<Map<string, string | null>> {
  if (doCache && Date.now() - doCache.fetchedAt < CACHE_TTL_MS) return doCache.byRef;
  if (doInFlight) return doInFlight;
  doInFlight = (async () => {
    try {
      const byRef = await fetchFulfillmentDos();
      doCache = { byRef, fetchedAt: Date.now() };
      return byRef;
    } catch (err) {
      if (doCache) return doCache.byRef;
      throw err;
    } finally {
      doInFlight = null;
    }
  })();
  return doInFlight;
}

/** What OMS says about this order's DO. Never throws: any trouble is 'unknown'. */
export async function getDoLookup(orderRef: string): Promise<DoLookup> {
  if (!omsConfigured()) return { status: 'unknown', why: 'OMS is not set up in PMS' };
  try {
    const byRef = await getFulfillmentDos();
    const key = refKey(orderRef);
    if (!byRef.has(key)) return { status: 'unknown', why: 'the order is not in OMS\'s list of active orders' };
    const doNumber = byRef.get(key);
    return doNumber ? { status: 'issued', doNumber } : { status: 'missing' };
  } catch (err) {
    return { status: 'unknown', why: err instanceof Error ? err.message : 'OMS could not be reached' };
  }
}
