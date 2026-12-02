import { beforeEach, afterEach, it, expect } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, LedgerNotFoundError, type Store } from '../store/index.js';
import { createGate, InvalidTransitionError, type Gate } from './index.js';

const provider = 'test-provider';
let store: Store;
let gate: Gate;
let time: string;
beforeEach(() => {
  time = '2026-12-02T00:00:00.000Z';
  let n = 0;
  const now = () => new Date(time);
  store = openStore({ dbPath: ':memory:', evidenceDir: join(tmpdir(), 'osint-gate-unused'), now,
    newId: prefix => prefix + '_' + ++n });
  gate = createGate({ store, now, limits: { [provider]: { daily: 100, monthly: 300 } } });
});
afterEach(() => {
  try { expect(store.verifyAuditChain()).toEqual({ ok: true }); } finally { store.close(); }
});
const req = (key: string, units: number) => ({ provider, method: 'lookup', params: { key }, worstCaseUnits: units });

it('refuses unknown providers and records only a refusal', () => {
  for (const p of ['other', 'constructor']) {
    const r = gate.reserve({ ...req('x', 1), provider: p });
    expect(r.decision).toBe('unknown_provider');
    expect(store.getLedgerByKey(r.requestKey)).toBeUndefined();
    expect(store.listEvents().at(-1)).toMatchObject({ type: 'gate_refused', payload: { decision: r.decision } });
  }
  expect(store.listEvents().filter(e => e.type === 'ledger_reserved')).toHaveLength(0);
});

it('checks unsettled and duplicate keys before limits', () => {
  const input = req('x', 100);
  const { ledgerId } = gate.reserve(input);
  expect(gate.reserve(input)).toMatchObject({ decision: 'unsettled', ledgerId });
  gate.markUnknown(ledgerId!, 'timeout');
  expect(gate.reserve(input)).toMatchObject({ decision: 'unsettled', ledgerId });
  expect(gate.settle(ledgerId!, 101).overrun).toBe(true);
  expect(gate.reserve(input)).toMatchObject({ decision: 'duplicate', ledgerId });
  expect(store.listEvents().filter(e => e.type === 'gate_refused')).toHaveLength(3);
  expect(store.listEvents().filter(e => e.type === 'ledger_reserved')).toHaveLength(1);
});

it('enforces inclusive daily and monthly limits and resets at the first KST midnight of January', () => {
  gate.reserve(req('a', 90));
  const daily = gate.reserve(req('b', 11));
  expect(daily.decision).toBe('over_daily_limit');
  expect(store.getLedgerByKey(daily.requestKey)).toBeUndefined();
  expect(gate.reserve(req('c', 10)).decision).toBe('reserved');
  for (const day of [3, 4]) {
    time = '2026-12-0' + day + 'T00:00:00.000Z';
    expect(gate.reserve(req(String(day), 100)).decision).toBe('reserved');
  }
  for (const at of ['2026-12-05T00:00:00.000Z', '2026-12-31T14:59:59.999Z']) {
    time = at;
    const monthly = gate.reserve(req('new', 1));
    expect(monthly.decision).toBe('over_monthly_limit');
    expect(store.getLedgerByKey(monthly.requestKey)).toBeUndefined();
  }
  time = '2026-12-31T15:00:00.000Z';
  expect(gate.reserve(req('new', 1)).decision).toBe('reserved');
});

it('accounts for states and reuses released reservations', () => {
  gate.reserve(req('active', 10));
  gate.settle(gate.reserve(req('done', 10)).ledgerId!, 4);
  const id = gate.reserve(req('released', 10)).ledgerId!;
  gate.markUnknown(id, 'check');
  gate.release(id);
  gate.markUnknown(gate.reserve(req('unknown', 5)).ledgerId!, 'check');
  expect(gate.usage(provider)).toEqual({ daily: 19, monthly: 19 });
  expect(() => gate.markUnknown(id, 'x')).toThrow(InvalidTransitionError);
  expect(gate.reserve(req('released', 9)).ledgerId).toBe(id);
  expect(store.getLedger(id)).toMatchObject({ state: 'reserved', attempts: 2, actualUnits: null, settledAt: null, note: null });
});

it('rejects illegal units, missing entries and terminal transitions', () => {
  for (const n of [-1, 1.5]) expect(() => gate.reserve(req('x', n))).toThrow(RangeError);
  expect(() => gate.release('missing')).toThrow(LedgerNotFoundError);
  const id = gate.reserve(req('x', 10)).ledgerId!;
  expect(() => gate.settle(id, -1)).toThrow(RangeError);
  expect(gate.settle(id, 12).overrun).toBe(true);
  expect(() => gate.settle(id, 0)).toThrow(InvalidTransitionError);
  expect(() => gate.release(id)).toThrow(InvalidTransitionError);
  expect(() => gate.markUnknown(id, 'x')).toThrow(InvalidTransitionError);
});
