/**
 * The TMS client with fetch stubbed: no network, nothing written anywhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.TMS_API_URL = 'https://tms.example.test/';
process.env.TMS_API_KEY = 'k-test';

const { getDoForOrder, getDoRecord, resetTmsCache, tmsConfigured } = await import('../tmsClient.js');

const rec = (doNumber: string, orderRef: string, movementType: string, containerNos: string[] = []) => ({
  doNumber,
  order: { orderReceivedNumber: orderRef, movementType },
  placement: containerNos.length ? { containerNos } : null,
});
const feed = (records: unknown[]) => ({ ok: true, status: 200, json: async () => ({ ok: true, total: records.length, records }) });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers();
  resetTmsCache();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('tmsClient', () => {
  it('is configured when both settings are present', () => {
    expect(tmsConfigured()).toBe(true);
  });

  it('finds the DO for an order whatever the spelling of the order number, sending the key', async () => {
    fetchMock.mockResolvedValue(feed([rec('1003159', 'OR712', 'Sale'), rec('1003100', 'OR640', 'Lease')]));
    expect(await getDoForOrder('or-712')).toEqual({ status: 'issued', doNumber: '1003159' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://tms.example.test/api/v1/orders?limit=500&offset=0');
    expect((init as { headers: Record<string, string> }).headers['X-API-Key']).toBe('k-test');
  });

  it('answers a second question from its cache, then re-reads after the cache expires', async () => {
    fetchMock.mockResolvedValue(feed([rec('1003159', 'OR712', 'Sale')]));
    await getDoForOrder('OR712');
    await getDoForOrder('OR999');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3 * 60 * 1000);
    await getDoForOrder('OR712');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('says missing when the feed has no DO for the order, and skips rows with no DO number', async () => {
    fetchMock.mockResolvedValue(feed([rec('', 'OR555', ''), rec('1003159', 'OR712', 'Sale')]));
    expect(await getDoForOrder('OR555')).toEqual({ status: 'missing' });
  });

  it('looks a DO up by number, case-insensitively, with its movement type and containers', async () => {
    fetchMock.mockResolvedValue(feed([rec('1003200', 'OR640', 'Offlease', ['CXRU1040451'])]));
    expect(await getDoRecord(' 1003200 ')).toEqual({ status: 'found', doNumber: '1003200', movementType: 'Offlease', containerNos: ['CXRU1040451'] });
    expect(await getDoRecord('42')).toEqual({ status: 'missing' });
  });

  it('never throws: a refused key or a network error comes back as unknown', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) });
    expect(await getDoForOrder('OR712')).toEqual({ status: 'unknown', why: 'the TMS key is not allowed to read orders' });
    fetchMock.mockRejectedValue(new Error('socket hang up'));
    expect(await getDoRecord('1')).toEqual({ status: 'unknown', why: 'socket hang up' });
  });

  it('pages through a long feed', async () => {
    const page = (from: number, n: number, total: number) => ({ ok: true, status: 200, json: async () => ({ total, records: Array.from({ length: n }, (_, i) => rec(String(from + i), 'OR' + (from + i), 'Sale')) }) });
    fetchMock.mockResolvedValueOnce(page(1, 500, 600)).mockResolvedValueOnce(page(501, 100, 600));
    expect(await getDoForOrder('OR560')).toEqual({ status: 'issued', doNumber: '560' });
    expect(fetchMock.mock.calls[1][0]).toContain('offset=500');
  });
});
