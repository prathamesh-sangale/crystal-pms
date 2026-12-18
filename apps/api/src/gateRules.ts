/**
 * The Gate In / Gate Out rules, decided from IMS's own "Master Sheet" status
 * (agreed with the owner 2026-11-24). Pure functions: the caller reads the
 * rows (imsLookup.ts, read-only) and passes them in, so nothing here can
 * write anywhere.
 *
 * Gate In is refused only when IMS already shows the container as plain
 * Stock at our own yard (any "Crystal Yard…" depot spelling). "STOCK -
 * Crystal Use" at our yard is allowed with a warning. Every other status
 * (OFFLEASE, WIP, In Transit, not in IMS at all, …) is allowed; Stock at
 * another depot is allowed with a warning, since that's a transfer in.
 *
 * Gate Out is allowed when IMS shows Stock, Blocked, LEASE, SALE or TRADING
 * (in stock, or assigned to an order). OMS moves a container to LEASE/SALE
 * *before* it physically leaves (4 of the 23 containers in the PMS yard
 * already showed LEASE when checked), so those must stay allowed. OFFLEASE
 * is allowed with a warning. Anything else (WIP, In Transit, Scrap, …) is
 * refused.
 *
 * Both rules fail OPEN: if IMS can't be read, or the container isn't in IMS,
 * the gate entry goes through with a warning. A Google outage must never
 * stop the gate.
 */

export interface ImsStatusRow {
  containerNo: string;
  productType: string;
  depot: string;
  /** Master Sheet column M. */
  current: string;
  /** Master Sheet column L, used only when Current is blank. */
  status: string;
}

export interface GateDecision {
  allowed: boolean;
  /** Why it was refused; set only when `allowed` is false. */
  reason: string | null;
  warnings: string[];
}

export function isOurYardDepot(depot: string): boolean {
  return depot.trim().toUpperCase().startsWith('CRYSTAL YARD');
}

function effectiveStatus(row: ImsStatusRow): string {
  return (row.current.trim() || row.status.trim()).toUpperCase();
}

function isStockStatus(status: string): boolean {
  return status === 'STOCK' || status.startsWith('STOCK ');
}

/** Stock (incl. "STOCK - Crystal Use"), anything Blocked, LEASE, SALE, TRADING. */
function isGateOutStatus(status: string): boolean {
  if (isStockStatus(status)) return true;
  if (status.includes('BLOCKED')) return true;
  return status === 'LEASE' || status === 'SALE' || status === 'TRADING';
}

/** IMS's Product Type in this app's Type vocabulary (same mapping as imsLookup's `mapType`). */
function productTypeAsTypeCode(raw: string): string | null {
  const t = raw.trim().toUpperCase();
  if (t === 'REEFER') return 'Reefer';
  if (t.startsWith('DRY')) return 'Dry';
  if (t === 'ISO' || t === 'ISO TANK') return 'ISO Tank';
  if (t === 'CCCS') return 'Porta Cabin';
  return null;
}

/**
 * The same container number can sit on two IMS rows for two different
 * physical units (e.g. one Dry, one Reefer). When the gate form's Type
 * matches some of those rows, only those count. When it matches none (or
 * no type is known), all rows count, so a real Stock row is never ignored.
 */
export function rowsForType(rows: ImsStatusRow[], typeCode: string | null | undefined): ImsStatusRow[] {
  if (!typeCode || rows.length <= 1) return rows;
  const wanted = typeCode.trim().toLowerCase();
  const sameType = rows.filter((r) => productTypeAsTypeCode(r.productType)?.toLowerCase() === wanted);
  return sameType.length > 0 ? sameType : rows;
}

function describe(row: ImsStatusRow): string {
  const status = row.current.trim() || row.status.trim() || 'no status';
  return `${status} at ${row.depot.trim() || 'no depot'}`;
}

export function evaluateGateIn(allRows: ImsStatusRow[], typeCode?: string | null): GateDecision {
  const rows = rowsForType(allRows, typeCode);
  if (rows.length === 0) {
    return { allowed: true, reason: null, warnings: ['Not found in IMS, so IMS could not confirm it. Gate-in allowed.'] };
  }
  const stockHere = rows.filter((r) => effectiveStatus(r) === 'STOCK' && isOurYardDepot(r.depot));
  if (stockHere.length > 0) {
    return {
      allowed: false,
      reason: `IMS already shows this container in stock at our yard (${stockHere.map(describe).join('; ')}). It has to be gated out before it can be gated in again.`,
      warnings: [],
    };
  }
  const warnings: string[] = [];
  // "STOCK - Crystal Use" at our yard is a warning, not a block (owner's
  // decision, 2026-11-24).
  const crystalUseHere = rows.filter((r) => isStockStatus(effectiveStatus(r)) && isOurYardDepot(r.depot));
  if (crystalUseHere.length > 0) {
    warnings.push(`IMS shows this container as ${crystalUseHere.map(describe).join('; ')}. Gate-in allowed; check IMS.`);
  }
  const stockElsewhere = rows.filter((r) => isStockStatus(effectiveStatus(r)) && !isOurYardDepot(r.depot));
  if (stockElsewhere.length > 0) {
    warnings.push(`IMS shows this container in stock at another depot (${stockElsewhere.map(describe).join('; ')}). Treating it as a transfer in.`);
  }
  return { allowed: true, reason: null, warnings };
}

export function evaluateGateOut(allRows: ImsStatusRow[], typeCode?: string | null): GateDecision {
  const rows = rowsForType(allRows, typeCode);
  if (rows.length === 0) {
    return { allowed: true, reason: null, warnings: ['Not found in IMS, so IMS could not confirm it. Gate-out allowed.'] };
  }
  if (rows.some((r) => isGateOutStatus(effectiveStatus(r)))) {
    return { allowed: true, reason: null, warnings: [] };
  }
  // Offlease is a warning, not a block (owner's decision, 2026-11-24): LMS and
  // TMS often set it before the container is physically back, so IMS can lag
  // behind the yard (e.g. CCLU1030700).
  const offlease = rows.filter((r) => effectiveStatus(r).startsWith('OFFLEASE'));
  if (offlease.length > 0) {
    return {
      allowed: true,
      reason: null,
      warnings: [`IMS still shows this container as ${offlease.map(describe).join('; ')}. Gate-out allowed; IMS may need updating.`],
    };
  }
  return {
    allowed: false,
    reason: `IMS shows this container as ${rows.map(describe).join('; ')}. Gate-out needs IMS to show Stock, Blocked, LEASE, SALE or TRADING.`,
    warnings: [],
  };
}

// ---------------------------------------------------------------- DO rules
//
// Delivery Order (DO) rules, agreed with the owner 2026-12-18 and switched by
// GATE_DO_RULES_ENABLED, separate from the IMS rules above:
//  - Gate Out: the order picked from OMS must have a DO issued. The DO is
//    looked up in TMS (tmsClient.ts), where DOs are raised; OMS's own list is
//    only a fallback when TMS isn't set up. Both are only ever read, and the
//    rule fails OPEN like every other one here: when the source can't say
//    (down, key refused, not configured) the gate entry goes through with a
//    warning.
//  - Gate In: a container the gate person marks "Off-lease return" (IMS only
//    pre-selects it) must come with a DO number typed in. When TMS can be
//    asked, that number must be a real TMS DO, an Offlease one, and (once a
//    vehicle is placed and TMS lists containers) one that names this container.
// A refusal here can be overridden by an Admin who writes down why.

/** What TMS (or, as a fallback, OMS) said about an order's DO. */
export type DoLookup =
  | { status: 'issued'; doNumber: string }
  /** The source was asked and holds no DO for this order. */
  | { status: 'missing' }
  /** Couldn't say: unreachable, not configured, key refused, or (OMS fallback) the order isn't in its active list. */
  | { status: 'unknown'; why: string };

export interface DoDecision extends GateDecision {
  /** The DO to record on the gate entry: OMS's number at Gate Out, the typed one at Gate In. */
  doNumber: string | null;
}

export function evaluateGateOutDo(orderNumber: string, lookup: DoLookup, source: 'TMS' | 'OMS' = 'TMS'): DoDecision {
  const order = orderNumber.trim() || 'this order';
  if (lookup.status === 'issued') return { allowed: true, reason: null, warnings: [], doNumber: lookup.doNumber };
  if (lookup.status === 'missing') {
    return {
      allowed: false,
      reason: `${source} shows no DO issued yet for ${order}. A container can only leave on an order whose DO has been issued.`,
      warnings: [],
      doNumber: null,
    };
  }
  return {
    allowed: true,
    reason: null,
    warnings: [`Couldn't confirm a DO for ${order} in ${source} (${lookup.why}). Gate-out allowed.`],
    doNumber: null,
  };
}

/** True when any of the container's IMS rows (for the form's Type) says OFFLEASE. */
export function isOffleaseInIms(allRows: ImsStatusRow[], typeCode?: string | null): boolean {
  return rowsForType(allRows, typeCode).some((r) => effectiveStatus(r).startsWith('OFFLEASE'));
}

/** What the gate person picked on the Gate In form. */
export type ArrivalType = 'new' | 'offlease';

/**
 * Does this Gate In need a DO? The person at the gate chooses "New" or
 * "Off-lease return" and that choice decides. When there is no choice (an
 * older client), IMS's OFFLEASE status stands in for it; null = nobody can say.
 */
export function gateInNeedsDo(arrival: unknown, imsOfflease: boolean | null): boolean | null {
  if (arrival === 'offlease') return true;
  if (arrival === 'new') return false;
  return imsOfflease;
}

export function evaluateGateInDo(needsDo: boolean | null, doNumber: string): DoDecision {
  const typed = doNumber.trim();
  if (needsDo === true && typed === '') {
    return {
      allowed: false,
      reason: 'This is an off-lease return. A DO number is required to gate it in.',
      warnings: [],
      doNumber: null,
    };
  }
  // null: nobody could say whether it's off-lease, so the DO can't be required.
  return { allowed: true, reason: null, warnings: [], doNumber: typed || null };
}

/** What TMS holds for a DO number typed at Gate In. */
export type DoRecordLookup =
  | { status: 'found'; doNumber: string; movementType: string; containerNos: string[] }
  | { status: 'missing' }
  | { status: 'unknown'; why: string };

const containerKey = (v: string): string => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Gate In, off-lease return: is the DO the person typed a real TMS DO for
 * this? Refuses a number TMS doesn't know, a DO that isn't an Offlease one,
 * and (only when TMS lists containers on it, which it does once a vehicle is
 * placed) one that doesn't name this container. TMS writes a swapped pair as
 * "AAAU1234567 (BBBU7654321)", so a container matches anywhere in an entry.
 * When TMS can't say, the DO is accepted with a warning.
 */
export function evaluateGateInDoRecord(containerId: string, typedDo: string, lookup: DoRecordLookup): DoDecision {
  const typed = typedDo.trim();
  if (lookup.status === 'unknown') {
    return { allowed: true, reason: null, warnings: [`Couldn't check DO ${typed} in TMS (${lookup.why}). Gate-in allowed.`], doNumber: typed };
  }
  const refuse = (reason: string): DoDecision => ({ allowed: false, reason, warnings: [], doNumber: null });
  if (lookup.status === 'missing') return refuse(`DO ${typed} was not found in TMS. Check the number, or ask for the DO to be raised.`);
  if (!/off-?lease/i.test(lookup.movementType)) {
    return refuse(`DO ${lookup.doNumber} in TMS is ${lookup.movementType ? `a ${lookup.movementType}` : 'not an Offlease'} DO. An off-lease return needs an Offlease DO.`);
  }
  const me = containerKey(containerId);
  const listed = lookup.containerNos.map(containerKey).filter(Boolean);
  if (me.length >= 4 && listed.length > 0 && !listed.some((n) => n.includes(me))) {
    return refuse(`DO ${lookup.doNumber} in TMS is for ${lookup.containerNos.join(', ')}, not ${containerId.trim()}.`);
  }
  return { allowed: true, reason: null, warnings: [], doNumber: lookup.doNumber };
}

/** An Admin may override a DO refusal, but only with a written reason. */
export function doOverrideAccepted(role: string | undefined, reason: unknown): boolean {
  return role === 'manager' && typeof reason === 'string' && reason.trim().length >= 3;
}

/** Used when IMS can't be read at all: never block the gate on a Google outage. */
export function imsUnavailableDecision(kind: 'in' | 'out'): GateDecision {
  return {
    allowed: true,
    reason: null,
    warnings: [`Couldn't reach IMS to check this container. Gate-${kind} allowed.`],
  };
}
