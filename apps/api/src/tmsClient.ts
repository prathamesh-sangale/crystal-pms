import { env } from './env.js';
import type { DoLookup, DoRecordLookup } from './gateRules.js';
import { refKey } from './omsOrderSearch.js';

/**
 * Read-only client for the Crystal TMS (transport) API, where a Delivery
 * Order is actually raised and numbered. A TMS DO carries its number, the OMS
 * order it belongs to (`order.orderReceivedNumber`), its movement type
 * (Sale, Lease, Offlease, ...) and, once a vehicle is placed, its containers.
 *
 * Only GET /api/v1/orders is used (key scope `orders`). TMS ignores every
 * filter that matters here, so the whole list is read page by page and
 * matched in memory, then cached for a couple of minutes. Nothing here ever
 * writes to TMS. Nothing here throws either: any trouble comes back as
 * `unknown`, and the gate rules treat unknown as "allow with a warning".
 */

const PAGE_LIMIT = 500; // TMS's maximum page size
const CACHE_TTL_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 12_000;
const MAX_PAGES = 20; // 10,000 DOs; a runaway feed can't loop forever

interface TmsRaw {
  doNumber?: unknown;
  order?: { orderReceivedNumber?: unknown; movementType?: unknown } | null;
  placement?: { containerNos?: unknown } | null;
}

interface TmsDo {
  doNumber: string;
  orderRef: string;
  movementType: string;
  containerNos: string[];
}

export function tmsConfigured(): boolean {
  return Boolean(env.TMS_API_URL && env.TMS_API_KEY);
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function toTmsDo(raw: TmsRaw): TmsDo | null {
  const doNumber = text(raw.doNumber);
  if (!doNumber) return null; // a "no DO required" row has no number
  const nos = Array.isArray(raw.placement?.containerNos) ? raw.placement.containerNos.map(text).filter(Boolean) : [];
  return {
    doNumber,
    orderRef: text(raw.order?.orderReceivedNumber),
    movementType: text(raw.order?.movementType),
    containerNos: nos,
  };
}

async function fetchAllDos(): Promise<TmsDo[]> {
  const base = (env.TMS_API_URL ?? '').replace(/\/+$/, '');
  const out: TmsDo[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(`${base}/api/v1/orders?limit=${PAGE_LIMIT}&offset=${page * PAGE_LIMIT}`, {
      headers: { 'X-API-Key': env.TMS_API_KEY ?? '', accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(
        res.status === 403 ? 'the TMS key is not allowed to read orders' : res.status === 401 ? 'the TMS key was not accepted' : `TMS answered ${res.status}`
      );
    }
    const body = (await res.json()) as { records?: unknown; total?: unknown };
    const records = Array.isArray(body.records) ? (body.records as TmsRaw[]) : [];
    for (const r of records) {
      const d = toTmsDo(r);
      if (d) out.push(d);
    }
    const total = typeof body.total === 'number' ? body.total : records.length;
    if (records.length === 0 || (page + 1) * PAGE_LIMIT >= total) return out;
  }
  return out;
}

let cache: { dos: TmsDo[]; fetchedAt: number } | null = null;
let inFlight: Promise<TmsDo[]> | null = null;

async function getDos(): Promise<TmsDo[]> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.dos;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const dos = await fetchAllDos();
      cache = { dos, fetchedAt: Date.now() };
      return dos;
    } catch (err) {
      if (cache) return cache.dos; // a stale list beats no answer
      throw err;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** For tests: forget the cached list so the next question reads it afresh. */
export function resetTmsCache(): void {
  cache = null;
  inFlight = null;
}

const whyOf = (err: unknown): string => (err instanceof Error ? err.message : 'TMS could not be reached');

/**
 * Gate Out: does TMS hold a DO for this OMS order? TMS lists every DO, not
 * just active ones, so no DO for the order is a real "missing". The feed is
 * newest first, so the latest DO is the one reported when an order has several.
 */
export async function getDoForOrder(orderRef: string): Promise<DoLookup> {
  if (!tmsConfigured()) return { status: 'unknown', why: 'TMS is not set up in PMS' };
  const key = refKey(orderRef);
  if (!key) return { status: 'unknown', why: 'no order number to look up' };
  try {
    const hit = (await getDos()).find((d) => d.orderRef && refKey(d.orderRef) === key);
    return hit ? { status: 'issued', doNumber: hit.doNumber } : { status: 'missing' };
  } catch (err) {
    return { status: 'unknown', why: whyOf(err) };
  }
}

/** Gate In: what TMS holds for a DO number typed at the gate. */
export async function getDoRecord(doNumber: string): Promise<DoRecordLookup> {
  if (!tmsConfigured()) return { status: 'unknown', why: 'TMS is not set up in PMS' };
  const wanted = doNumber.trim().toUpperCase();
  if (!wanted) return { status: 'unknown', why: 'no DO number to look up' };
  try {
    const hit = (await getDos()).find((d) => d.doNumber.toUpperCase() === wanted);
    return hit ? { status: 'found', doNumber: hit.doNumber, movementType: hit.movementType, containerNos: hit.containerNos } : { status: 'missing' };
  } catch (err) {
    return { status: 'unknown', why: whyOf(err) };
  }
}
