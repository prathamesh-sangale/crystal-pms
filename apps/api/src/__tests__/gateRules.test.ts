/**
 * Pure-function tests for the IMS-based Gate In / Gate Out rules. No network,
 * no database: rows are built in memory, so this file is always safe to run.
 */
import { describe, expect, it } from 'vitest';
import {
  doOverrideAccepted,
  evaluateGateIn,
  evaluateGateInDo,
  evaluateGateOut,
  evaluateGateOutDo,
  gateInNeedsDo,
  imsUnavailableDecision,
  isOffleaseInIms,
  rowsForType,
  type ImsStatusRow,
} from '../gateRules.js';

const row = (over: Partial<ImsStatusRow>): ImsStatusRow => ({
  containerNo: 'CXRU1040451',
  productType: 'Reefer',
  depot: 'Crystal Yard New',
  current: 'Stock',
  status: 'Stock',
  ...over,
});

describe('Gate In rule', () => {
  it('refuses when IMS shows Stock at our yard, whatever the depot spelling', () => {
    for (const depot of ['Crystal Yard', 'Crystal Yard New', 'CRYSTAL YARD', 'Crystal yard new', 'Crystal Yard New - Offce']) {
      const d = evaluateGateIn([row({ depot })]);
      expect(d.allowed, depot).toBe(false);
      expect(d.reason).toMatch(/already shows this container in stock/);
    }
  });

  it('allows "STOCK - Crystal Use" at our yard, with a warning', () => {
    const d = evaluateGateIn([row({ current: 'STOCK - Crystal Use' })]);
    expect(d.allowed).toBe(true);
    expect(d.warnings.join(' ')).toMatch(/STOCK - Crystal Use/);
  });

  it('allows every non-stock status at our yard', () => {
    for (const current of ['WIP', 'In Transit', 'Offlease', 'OFFLEASE', 'LEASE', 'SALE', 'Blocked', 'MACHINE BLOCKED']) {
      expect(evaluateGateIn([row({ current })]).allowed, current).toBe(true);
    }
  });

  it('allows Stock at another depot, with a transfer warning', () => {
    const d = evaluateGateIn([row({ depot: 'BCT Depot' })]);
    expect(d.allowed).toBe(true);
    expect(d.warnings.join(' ')).toMatch(/another depot/);
  });

  it('allows a container IMS has never heard of, with a warning', () => {
    const d = evaluateGateIn([]);
    expect(d.allowed).toBe(true);
    expect(d.warnings).toHaveLength(1);
  });

  it('falls back to Status when Current is blank', () => {
    expect(evaluateGateIn([row({ current: '', status: 'STOCK' })]).allowed).toBe(false);
    expect(evaluateGateIn([row({ current: '  ', status: 'WIP' })]).allowed).toBe(true);
  });

  it('only counts the row of the same type when one number sits on two IMS rows', () => {
    const rows = [row({ productType: 'Dry', current: 'Stock' }), row({ productType: 'Reefer', current: 'OFFLEASE' })];
    expect(evaluateGateIn(rows, 'Reefer').allowed).toBe(true);
    expect(evaluateGateIn(rows, 'Dry').allowed).toBe(false);
    // Type unknown, or matching neither row: every row counts, so the Stock row still blocks.
    expect(evaluateGateIn(rows).allowed).toBe(false);
    expect(evaluateGateIn(rows, 'ISO Tank').allowed).toBe(false);
  });

  it('matches IMS cabin code CCCS to Porta Cabin', () => {
    const rows = [row({ productType: 'CCCS', current: 'Stock' }), row({ productType: 'Dry', current: 'SALE' })];
    expect(rowsForType(rows, 'Porta Cabin')).toEqual([rows[0]]);
  });
});

describe('Gate Out rule', () => {
  it('allows Stock, Blocked, LEASE, SALE and TRADING, including OMS setting LEASE before the container leaves', () => {
    for (const current of ['Stock', 'STOCK', 'STOCK - Crystal Use', 'Blocked', 'MACHINE BLOCKED', 'LEASE', 'Lease ', 'SALE', 'TRADING']) {
      expect(evaluateGateOut([row({ current })]).allowed, current).toBe(true);
    }
  });

  it('refuses statuses that mean the container is not at the yard to leave', () => {
    for (const current of ['WIP', 'In Transit', 'Scrap', 'Machine Consumed']) {
      const d = evaluateGateOut([row({ current })]);
      expect(d.allowed, current).toBe(false);
      expect(d.reason).toMatch(/Gate-out needs IMS to show/);
    }
  });

  it('allows Offlease with a warning (IMS often lags the physical return)', () => {
    for (const current of ['Offlease', 'OFFLEASE', 'Offlease ']) {
      const d = evaluateGateOut([row({ current })]);
      expect(d.allowed, current).toBe(true);
      expect(d.warnings.join(' ')).toMatch(/may need updating/);
    }
  });

  it('allows a container IMS has never heard of, with a warning (never blocks real work on missing IMS data)', () => {
    const d = evaluateGateOut([]);
    expect(d.allowed).toBe(true);
    expect(d.warnings).toHaveLength(1);
  });
});

describe('IMS unavailable', () => {
  it('fails open for both directions', () => {
    expect(imsUnavailableDecision('in').allowed).toBe(true);
    expect(imsUnavailableDecision('out').allowed).toBe(true);
  });
});

describe('Gate Out DO rule', () => {
  it('allows when OMS shows a DO issued, and records its number', () => {
    const d = evaluateGateOutDo('OR712', { status: 'issued', doNumber: 'DO-0412' });
    expect(d).toEqual({ allowed: true, reason: null, warnings: [], doNumber: 'DO-0412' });
  });

  it('refuses when the order is in OMS with no DO yet, naming the order', () => {
    const d = evaluateGateOutDo('OR712', { status: 'missing' });
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/OR712/);
    expect(d.reason).toMatch(/no DO issued/);
    expect(d.doNumber).toBeNull();
  });

  it('fails open with a warning when OMS cannot say', () => {
    const d = evaluateGateOutDo('OR712', { status: 'unknown', why: 'OMS did not answer' });
    expect(d.allowed).toBe(true);
    expect(d.warnings.join(' ')).toMatch(/OMS did not answer/);
  });
});

describe('Gate In DO rule (off-lease)', () => {
  it('detects OFFLEASE in any spelling, for the matching type', () => {
    for (const current of ['Offlease', 'OFFLEASE', 'OFFLEASE - at customer']) {
      expect(isOffleaseInIms([row({ current })]), current).toBe(true);
    }
    for (const current of ['Stock', 'LEASE', 'WIP', 'In Transit']) {
      expect(isOffleaseInIms([row({ current })]), current).toBe(false);
    }
    // Same number on two units: only the row for the form's Type counts.
    const rows = [row({ productType: 'Dry', current: 'Stock' }), row({ productType: 'Reefer', current: 'Offlease' })];
    expect(isOffleaseInIms(rows, 'Reefer')).toBe(true);
    expect(isOffleaseInIms(rows, 'Dry')).toBe(false);
  });

  it('refuses an off-lease gate-in with no DO number, even a blank-looking one', () => {
    for (const typed of ['', '   ']) {
      const d = evaluateGateInDo(true, typed);
      expect(d.allowed, JSON.stringify(typed)).toBe(false);
      expect(d.reason).toMatch(/DO number is required/);
    }
  });

  it('allows an off-lease gate-in with a DO number, and records it trimmed', () => {
    expect(evaluateGateInDo(true, ' DO-77 ')).toEqual({ allowed: true, reason: null, warnings: [], doNumber: 'DO-77' });
  });

  it('never requires a DO when the container is not off-lease, or IMS cannot say', () => {
    expect(evaluateGateInDo(false, '').allowed).toBe(true);
    expect(evaluateGateInDo(null, '').allowed).toBe(true);
    expect(evaluateGateInDo(false, 'DO-1').doNumber).toBe('DO-1');
  });
});

describe('Gate In: who decides that a DO is needed', () => {
  it('the gate person\'s choice wins over IMS, either way', () => {
    expect(gateInNeedsDo('offlease', false)).toBe(true);
    expect(gateInNeedsDo('offlease', null)).toBe(true);
    expect(gateInNeedsDo('new', true)).toBe(false);
  });

  it('falls back to IMS when there is no choice, and stays unknown when IMS cannot say', () => {
    expect(gateInNeedsDo(undefined, true)).toBe(true);
    expect(gateInNeedsDo(undefined, false)).toBe(false);
    expect(gateInNeedsDo(undefined, null)).toBeNull();
    expect(gateInNeedsDo('anything else', true)).toBe(true);
  });
});

describe('DO override', () => {
  it('needs an Admin and a written reason', () => {
    expect(doOverrideAccepted('manager', 'Customer DO is on the way, truck is waiting')).toBe(true);
    expect(doOverrideAccepted('manager', '')).toBe(false);
    expect(doOverrideAccepted('manager', '  ')).toBe(false);
    expect(doOverrideAccepted('manager', undefined)).toBe(false);
    for (const role of ['supervisor', 'technician', 'viewer', undefined]) {
      expect(doOverrideAccepted(role, 'a perfectly good reason'), String(role)).toBe(false);
    }
  });
});
