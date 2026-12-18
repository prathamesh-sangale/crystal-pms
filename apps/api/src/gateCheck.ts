import type { FastifyBaseLogger } from 'fastify';
import { env } from './env.js';
import {
  doOverrideAccepted,
  evaluateGateIn,
  evaluateGateInDo,
  evaluateGateInDoRecord,
  evaluateGateOut,
  evaluateGateOutDo,
  gateInNeedsDo,
  imsUnavailableDecision,
  isOffleaseInIms,
  type ArrivalType,
  type DoDecision,
  type GateDecision,
} from './gateRules.js';
import { findMasterSheetStatus } from './imsLookup.js';
import { getDoLookup } from './omsClient.js';
import { getDoForOrder, getDoRecord, tmsConfigured } from './tmsClient.js';

/** Off unless GATE_RULES_ENABLED is exactly "true": gate entries behave as before. */
export function gateRulesEnabled(): boolean {
  return env.GATE_RULES_ENABLED === 'true';
}

/**
 * Reads IMS (only reads) and applies the agreed Gate In / Gate Out rule.
 * Fails open: if IMS can't be read, the gate entry is allowed with a warning.
 */
export async function checkGate(
  kind: 'in' | 'out',
  containerId: string,
  typeCode: string | null | undefined,
  log?: FastifyBaseLogger
): Promise<GateDecision> {
  let rows;
  try {
    rows = await findMasterSheetStatus(containerId);
  } catch (err) {
    log?.warn({ err, containerId }, 'IMS status read failed; gate rule fails open');
    return imsUnavailableDecision(kind);
  }
  return kind === 'in' ? evaluateGateIn(rows, typeCode) : evaluateGateOut(rows, typeCode);
}

/** Off unless GATE_DO_RULES_ENABLED is exactly "true": the Delivery Order rules don't apply. */
export function gateDoRulesEnabled(): boolean {
  return env.GATE_DO_RULES_ENABLED === 'true';
}

/** True / false from IMS's Master Sheet; null when IMS can't be read (the DO rule then can't be required). */
export async function imsIsOffLease(containerId: string, typeCode: string | null | undefined, log?: FastifyBaseLogger): Promise<boolean | null> {
  try {
    return isOffleaseInIms(await findMasterSheetStatus(containerId), typeCode);
  } catch (err) {
    log?.warn({ err, containerId }, 'IMS status read failed; off-lease unknown');
    return null;
  }
}

/**
 * Gate Out: is there a DO for the order? TMS is where DOs are raised, so it is
 * asked first; OMS's fulfillment list is only the fallback when TMS isn't set
 * up in PMS. Read-only either way.
 */
export async function checkGateOutDo(orderNumber: string): Promise<DoDecision> {
  if (tmsConfigured()) return evaluateGateOutDo(orderNumber, await getDoForOrder(orderNumber), 'TMS');
  return evaluateGateOutDo(orderNumber, await getDoLookup(orderNumber), 'OMS');
}

/**
 * Gate In: a container marked "Off-lease return" needs a DO number. The gate
 * person's choice decides; IMS is only asked (read-only) when no choice was
 * sent, and its answer comes back as `imsOfflease` so the form can pre-select
 * the choice. When the choice needs a DO and TMS is set up, the typed DO is
 * checked against TMS (real, Offlease, names this container).
 */
export async function checkGateInDo(
  containerId: string,
  typeCode: string | null | undefined,
  doNumber: string,
  arrival: ArrivalType | undefined,
  log?: FastifyBaseLogger
): Promise<DoDecision & { needsDo: boolean | null; imsOfflease: boolean | null }> {
  const imsOfflease = arrival ? null : await imsIsOffLease(containerId, typeCode, log);
  const needsDo = gateInNeedsDo(arrival, imsOfflease);
  const typed = evaluateGateInDo(needsDo, doNumber);
  if (typed.allowed && needsDo === true && typed.doNumber && tmsConfigured()) {
    return { ...evaluateGateInDoRecord(containerId, typed.doNumber, await getDoRecord(typed.doNumber)), needsDo, imsOfflease };
  }
  return { ...typed, needsDo, imsOfflease };
}

/**
 * Server-side enforcement of the DO rules on a saved gate entry. Returns the
 * refusal message, or null when the entry may go ahead: the rule passes, or an
 * Admin overrode it with a written reason (`doOverride.reason` on the entry).
 */
export async function doRuleRefusal(
  kind: 'in' | 'out',
  entry: Record<string, unknown>,
  ctx: { containerId: string; typeCode: string | null | undefined; role: string | undefined },
  log?: FastifyBaseLogger
): Promise<string | null> {
  const decision =
    kind === 'out'
      ? await checkGateOutDo(typeof entry.orderNumber === 'string' ? entry.orderNumber : '')
      : await checkGateInDo(ctx.containerId, ctx.typeCode, typeof entry.doNumber === 'string' ? entry.doNumber : '', entry.arrivalType === 'offlease' || entry.arrivalType === 'new' ? entry.arrivalType : undefined, log);
  if (decision.allowed) return null;
  const override = entry.doOverride as { reason?: unknown } | undefined;
  if (doOverrideAccepted(ctx.role, override?.reason)) return null;
  return decision.reason ?? 'The DO rule does not allow this gate entry.';
}
