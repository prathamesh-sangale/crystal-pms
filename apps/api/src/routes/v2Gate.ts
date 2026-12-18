import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requireScreen } from '../auth.js';
import { checkGate, checkGateInDo, checkGateOutDo, gateDoRulesEnabled, gateRulesEnabled } from '../gateCheck.js';
import { parseOr422 } from '../http.js';
import { getOpenOrders, getOrder, omsConfigured } from '../omsClient.js';
import { ordersForContainer, searchOrders, type OmsOrder } from '../omsOrderSearch.js';

const omsQuerySchema = z.object({
  q: z.string().max(40).optional(),
  containerId: z.string().max(40).optional(),
});

const gateCheckQuerySchema = z.object({
  kind: z.enum(['in', 'out']),
  containerId: z.string().min(1).max(40),
  typeCode: z.string().max(40).optional(),
  /** Gate Out: the order picked in OMS, for the DO rule. */
  orderNumber: z.string().max(40).optional(),
  /** Gate In: the DO number typed so far, for the off-lease DO rule. */
  doNumber: z.string().max(60).optional(),
  /** Gate In: what the gate person chose, which decides whether a DO is needed. */
  arrival: z.enum(['new', 'offlease']).optional(),
});

/** "OR-640" / "or 640" -> "OR640"; null unless it looks like a whole order number. */
function exactRefCandidate(q: string): string | null {
  const ref = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]+\d+$/.test(ref) ? ref : null;
}

/**
 * Two read-only helpers for the gate form:
 *  - `/api/v2/oms/orders`: Gate Out's order-number search against OMS
 *    (reads OMS only, through a read:core key).
 *  - `/api/v2/gate-check`: the IMS-based Gate In / Gate Out rule (reads IMS
 *    only) and the Delivery Order rules (reads OMS and IMS only). Each answers
 *    as "off" while its own switch (GATE_RULES_ENABLED / GATE_DO_RULES_ENABLED)
 *    isn't "true", so the form behaves exactly as before.
 * Neither route writes anything, anywhere.
 */
export async function v2GateRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authenticate);

  app.get('/api/v2/oms/orders', { preHandler: requireScreen('live', 'yard') }, async (request, reply) => {
    const query = await parseOr422(omsQuerySchema, request.query, reply);
    if (!query) return;
    if (!omsConfigured()) return reply.send({ enabled: false, available: false, orders: [], forContainer: [] });

    try {
      const open = await getOpenOrders();
      let orders: OmsOrder[] = query.q ? searchOrders(open, query.q) : [];
      // Not among the open orders (e.g. an order delivered in full): ask OMS for that exact number.
      const exact = query.q ? exactRefCandidate(query.q) : null;
      if (orders.length === 0 && exact) {
        const one = await getOrder(exact).catch(() => null);
        if (one) orders = [one];
      }
      const forContainer = query.containerId ? ordersForContainer(open, query.containerId) : [];
      return reply.send({ enabled: true, available: true, orders, forContainer });
    } catch (err) {
      request.log.warn({ err }, 'OMS order lookup failed');
      return reply.send({ enabled: true, available: false, orders: [], forContainer: [] });
    }
  });

  app.get('/api/v2/gate-check', { preHandler: requireScreen('live', 'yard') }, async (request, reply) => {
    const query = await parseOr422(gateCheckQuerySchema, request.query, reply);
    if (!query) return;
    const rulesOn = gateRulesEnabled();
    const doOn = gateDoRulesEnabled();
    if (!rulesOn && !doOn) return reply.send({ enabled: false, doRules: false, allowed: true, reason: null, warnings: [] });
    const decision = rulesOn ? await checkGate(query.kind, query.containerId, query.typeCode, request.log) : { allowed: true, reason: null, warnings: [] };

    // The DO rule's verdict travels separately from the IMS one: only it can be
    // overridden by an Admin, so the form has to tell the two apart.
    let doCheck: { applies: boolean; ok: boolean; reason: string | null; warnings: string[]; doNumber: string | null; offlease: boolean | null } | null = null;
    if (doOn && query.kind === 'out' && query.orderNumber?.trim()) {
      const d = await checkGateOutDo(query.orderNumber);
      doCheck = { applies: true, ok: d.allowed, reason: d.reason, warnings: d.warnings, doNumber: d.doNumber, offlease: null };
    } else if (doOn && query.kind === 'in') {
      const d = await checkGateInDo(query.containerId, query.typeCode, query.doNumber ?? '', query.arrival, request.log);
      doCheck = { applies: d.needsDo === true, ok: d.allowed, reason: d.reason, warnings: d.warnings, doNumber: d.doNumber, offlease: d.imsOfflease };
    }
    return reply.send({ enabled: rulesOn, doRules: doOn, ...decision, doCheck });
  });
}
