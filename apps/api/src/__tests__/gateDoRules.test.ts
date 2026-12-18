/**
 * The server-side enforcement of the Delivery Order rules (`doRuleRefusal`),
 * with OMS and IMS stubbed: no network, no database, no writes, so this file
 * is always safe to run.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getDoLookup = vi.fn();
const findMasterSheetStatus = vi.fn();
const tmsOn = vi.fn(() => false);
const getDoForOrder = vi.fn();
const getDoRecord = vi.fn();
vi.mock('../omsClient.js', () => ({ getDoLookup: (ref: string) => getDoLookup(ref) }));
vi.mock('../tmsClient.js', () => ({
  tmsConfigured: () => tmsOn(),
  getDoForOrder: (ref: string) => getDoForOrder(ref),
  getDoRecord: (n: string) => getDoRecord(n),
}));
vi.mock('../imsLookup.js', () => ({ findMasterSheetStatus: (id: string) => findMasterSheetStatus(id) }));

const { doRuleRefusal } = await import('../gateCheck.js');

const imsRow = (current: string) => ({ containerNo: 'CXRU1040451', productType: 'Reefer', depot: 'Customer site', current, status: current });
const ctx = (role: string | undefined) => ({ containerId: 'CXRU1040451', typeCode: 'Reefer', role });

beforeEach(() => {
  getDoLookup.mockReset();
  tmsOn.mockReset().mockReturnValue(false);
  getDoForOrder.mockReset();
  getDoRecord.mockReset();
  findMasterSheetStatus.mockReset();
});

describe('Gate Out: the order needs a DO in OMS', () => {
  it('passes when OMS shows a DO issued', async () => {
    getDoLookup.mockResolvedValue({ status: 'issued', doNumber: 'DO-1' });
    expect(await doRuleRefusal('out', { orderNumber: 'OR712' }, ctx('supervisor'))).toBeNull();
    expect(getDoLookup).toHaveBeenCalledWith('OR712');
  });

  it('refuses when the order has no DO yet', async () => {
    getDoLookup.mockResolvedValue({ status: 'missing' });
    expect(await doRuleRefusal('out', { orderNumber: 'OR712' }, ctx('supervisor'))).toMatch(/no DO issued yet for OR712/);
  });

  it('lets an Admin through with a written reason, and nobody else', async () => {
    getDoLookup.mockResolvedValue({ status: 'missing' });
    const entry = { orderNumber: 'OR712', doOverride: { reason: 'DO is with the customer, truck is waiting' } };
    expect(await doRuleRefusal('out', entry, ctx('manager'))).toBeNull();
    expect(await doRuleRefusal('out', entry, ctx('supervisor'))).toMatch(/no DO issued/);
    expect(await doRuleRefusal('out', entry, ctx(undefined))).toMatch(/no DO issued/);
  });

  it('does not let an Admin through with an empty or missing reason', async () => {
    getDoLookup.mockResolvedValue({ status: 'missing' });
    expect(await doRuleRefusal('out', { orderNumber: 'OR712', doOverride: { reason: '  ' } }, ctx('manager'))).toMatch(/no DO issued/);
    expect(await doRuleRefusal('out', { orderNumber: 'OR712' }, ctx('manager'))).toMatch(/no DO issued/);
  });

  it('fails open when OMS cannot say', async () => {
    getDoLookup.mockResolvedValue({ status: 'unknown', why: 'OMS did not answer' });
    expect(await doRuleRefusal('out', { orderNumber: 'OR712' }, ctx('supervisor'))).toBeNull();
  });
});

describe('Gate In: an off-lease container needs a DO number', () => {
  it('refuses an off-lease container with no DO number', async () => {
    findMasterSheetStatus.mockResolvedValue([imsRow('OFFLEASE')]);
    expect(await doRuleRefusal('in', {}, ctx('supervisor'))).toMatch(/DO number is required/);
    expect(await doRuleRefusal('in', { doNumber: '   ' }, ctx('supervisor'))).toMatch(/DO number is required/);
  });

  it('passes an off-lease container that has one, without asking OMS', async () => {
    findMasterSheetStatus.mockResolvedValue([imsRow('Offlease')]);
    expect(await doRuleRefusal('in', { doNumber: 'DO-77' }, ctx('supervisor'))).toBeNull();
    expect(getDoLookup).not.toHaveBeenCalled();
  });

  it('lets an Admin through with a written reason', async () => {
    findMasterSheetStatus.mockResolvedValue([imsRow('OFFLEASE')]);
    expect(await doRuleRefusal('in', { doOverride: { reason: 'DO to follow by email' } }, ctx('manager'))).toBeNull();
    expect(await doRuleRefusal('in', { doOverride: { reason: 'DO to follow by email' } }, ctx('supervisor'))).toMatch(/DO number is required/);
  });

  it('an "Off-lease return" choice needs a DO whatever IMS says, and IMS is not even asked', async () => {
    findMasterSheetStatus.mockResolvedValue([imsRow('Stock')]);
    expect(await doRuleRefusal('in', { arrivalType: 'offlease' }, ctx('supervisor'))).toMatch(/DO number is required/);
    expect(await doRuleRefusal('in', { arrivalType: 'offlease', doNumber: 'DO-5' }, ctx('supervisor'))).toBeNull();
    expect(findMasterSheetStatus).not.toHaveBeenCalled();
  });

  it('a "New" choice never needs a DO, even when IMS still says off-lease', async () => {
    findMasterSheetStatus.mockResolvedValue([imsRow('OFFLEASE')]);
    expect(await doRuleRefusal('in', { arrivalType: 'new' }, ctx('supervisor'))).toBeNull();
    expect(findMasterSheetStatus).not.toHaveBeenCalled();
  });

  it('an Admin can override an off-lease return with a written reason', async () => {
    const entry = { arrivalType: 'offlease', doOverride: { reason: 'DO to follow by email' } };
    expect(await doRuleRefusal('in', entry, ctx('manager'))).toBeNull();
    expect(await doRuleRefusal('in', entry, ctx('supervisor'))).toMatch(/DO number is required/);
  });

  it('never requires a DO for a container that is not off-lease', async () => {
    for (const current of ['Stock', 'WIP', 'In Transit', 'LEASE']) {
      findMasterSheetStatus.mockResolvedValue([imsRow(current)]);
      expect(await doRuleRefusal('in', {}, ctx('supervisor')), current).toBeNull();
    }
  });

  it('fails open when IMS cannot be read, or does not know the container', async () => {
    findMasterSheetStatus.mockRejectedValue(new Error('Sheets is down'));
    expect(await doRuleRefusal('in', {}, ctx('supervisor'))).toBeNull();
    findMasterSheetStatus.mockResolvedValue([]);
    expect(await doRuleRefusal('in', {}, ctx('supervisor'))).toBeNull();
  });
});

describe('Gate Out: TMS is where the DO is looked up', () => {
  beforeEach(() => tmsOn.mockReturnValue(true));

  it('passes when TMS holds a DO for the order, and never asks OMS', async () => {
    getDoForOrder.mockResolvedValue({ status: 'issued', doNumber: '1003159' });
    expect(await doRuleRefusal('out', { orderNumber: 'OR712' }, ctx('supervisor'))).toBeNull();
    expect(getDoForOrder).toHaveBeenCalledWith('OR712');
    expect(getDoLookup).not.toHaveBeenCalled();
  });

  it('refuses when TMS has no DO for the order, naming TMS', async () => {
    getDoForOrder.mockResolvedValue({ status: 'missing' });
    expect(await doRuleRefusal('out', { orderNumber: 'OR712' }, ctx('supervisor'))).toMatch(/TMS shows no DO issued yet for OR712/);
  });

  it('lets an Admin through with a reason, not a supervisor', async () => {
    getDoForOrder.mockResolvedValue({ status: 'missing' });
    const entry = { orderNumber: 'OR712', doOverride: { reason: 'DO sent on paper' } };
    expect(await doRuleRefusal('out', entry, ctx('manager'))).toBeNull();
    expect(await doRuleRefusal('out', entry, ctx('supervisor'))).toMatch(/TMS shows no DO/);
  });

  it('fails open when TMS cannot say', async () => {
    getDoForOrder.mockResolvedValue({ status: 'unknown', why: 'TMS answered 500' });
    expect(await doRuleRefusal('out', { orderNumber: 'OR712' }, ctx('supervisor'))).toBeNull();
  });
});

describe('Gate In: the typed DO is checked against TMS', () => {
  const off = { arrivalType: 'offlease' };
  const found = (over: Record<string, unknown> = {}) => ({ status: 'found', doNumber: '1003200', movementType: 'Offlease', containerNos: [], ...over });
  beforeEach(() => tmsOn.mockReturnValue(true));

  it('passes a real Offlease DO that lists no containers yet (nothing placed)', async () => {
    getDoRecord.mockResolvedValue(found());
    expect(await doRuleRefusal('in', { ...off, doNumber: '1003200' }, ctx('supervisor'))).toBeNull();
    expect(getDoRecord).toHaveBeenCalledWith('1003200');
  });

  it('passes when the DO names this container, including TMS\'s "A (B)" pair spelling', async () => {
    getDoRecord.mockResolvedValue(found({ containerNos: ['AAAU1111111', 'CXRU1040451 (CXRU1040452)'] }));
    expect(await doRuleRefusal('in', { ...off, doNumber: '1003200' }, ctx('supervisor'))).toBeNull();
  });

  it('refuses a DO number TMS does not know', async () => {
    getDoRecord.mockResolvedValue({ status: 'missing' });
    expect(await doRuleRefusal('in', { ...off, doNumber: '999' }, ctx('supervisor'))).toMatch(/DO 999 was not found in TMS/);
  });

  it('refuses a DO that is not an Offlease one', async () => {
    getDoRecord.mockResolvedValue(found({ movementType: 'Sale' }));
    expect(await doRuleRefusal('in', { ...off, doNumber: '1003200' }, ctx('supervisor'))).toMatch(/a Sale DO.*needs an Offlease DO/);
  });

  it('refuses a DO that names other containers', async () => {
    getDoRecord.mockResolvedValue(found({ containerNos: ['AAAU1111111'] }));
    expect(await doRuleRefusal('in', { ...off, doNumber: '1003200' }, ctx('supervisor'))).toMatch(/is for AAAU1111111, not CXRU1040451/);
  });

  it('an Admin can go on past a TMS refusal with a reason', async () => {
    getDoRecord.mockResolvedValue({ status: 'missing' });
    const entry = { ...off, doNumber: '999', doOverride: { reason: 'DO being raised today' } };
    expect(await doRuleRefusal('in', entry, ctx('manager'))).toBeNull();
    expect(await doRuleRefusal('in', entry, ctx('supervisor'))).toMatch(/not found in TMS/);
  });

  it('accepts the number when TMS cannot say', async () => {
    getDoRecord.mockResolvedValue({ status: 'unknown', why: 'TMS answered 500' });
    expect(await doRuleRefusal('in', { ...off, doNumber: '1003200' }, ctx('supervisor'))).toBeNull();
  });

  it('does not ask TMS for a "New" container, or when no DO was typed', async () => {
    expect(await doRuleRefusal('in', { arrivalType: 'new', doNumber: '1' }, ctx('supervisor'))).toBeNull();
    expect(await doRuleRefusal('in', off, ctx('supervisor'))).toMatch(/DO number is required/);
    expect(getDoRecord).not.toHaveBeenCalled();
  });
});
