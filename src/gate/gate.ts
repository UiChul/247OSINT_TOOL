import { canonicalJson } from '../core/hash.js';
import { requestKey, type RequestKeyInput } from '../core/request-key.js';
import { kstDayRange, kstMonthRange } from '../core/window.js';
import { LedgerNotFoundError, type Store, type LedgerEntry } from '../store/index.js';

export type GateLimits = Readonly<Record<string, { daily: number; monthly: number }>>;
export interface ReserveRequest extends RequestKeyInput { worstCaseUnits: number }
export type ReserveDecision = 'reserved' | 'duplicate' | 'unsettled' | 'unknown_provider' | 'over_daily_limit' | 'over_monthly_limit';
export interface ReserveResult { decision: ReserveDecision; requestKey: string; ledgerId?: string }
export interface Gate {
  reserve(req: ReserveRequest): ReserveResult;
  settle(ledgerId: string, actualUnits: number): LedgerEntry & { overrun: boolean };
  release(ledgerId: string): LedgerEntry;
  markUnknown(ledgerId: string, note: string): LedgerEntry;
  usage(provider: string): { daily: number; monthly: number };
}
export class InvalidTransitionError extends Error {}

function checkUnits(units: number) {
  if (!Number.isInteger(units) || units < 0) throw new RangeError('Expected nonnegative integer units.');
}

export function createGate({ store, now, limits }: { store: Store; now: () => Date; limits: GateLimits }): Gate {
  function usage(provider: string, at: Date) {
    const day = kstDayRange(at);
    const month = kstMonthRange(at);
    return { daily: store.sumLedgerUnits(provider, day.fromIso, day.toIso),
      monthly: store.sumLedgerUnits(provider, month.fromIso, month.toIso) };
  }

  function pending(id: string, allowUnknown: boolean) {
    const row = store.getLedger(id);
    if (!row) throw new LedgerNotFoundError(id);
    if (row.state !== 'reserved' && !(allowUnknown && row.state === 'unknown')) throw new InvalidTransitionError(row.state);
    return row;
  }

  return {
    reserve(req) {
      const { provider, method, params, worstCaseUnits } = req;
      checkUnits(worstCaseUnits);
      const key = requestKey(req);
      function refuse(decision: Exclude<ReserveDecision, 'reserved'>, ledgerId?: string): ReserveResult {
        store.appendEvent('gate_refused', { provider, method, requestKey: key, decision });
        return ledgerId === undefined ? { decision, requestKey: key } : { decision, requestKey: key, ledgerId };
      }
      const limit = Object.hasOwn(limits, provider) && limits[provider];
      if (!limit) return refuse('unknown_provider');
      const existing = store.getLedgerByKey(key);
      if (existing?.state === 'settled') return refuse('duplicate', existing.id);
      if (existing && existing.state !== 'released') return refuse('unsettled', existing.id);
      const at = now();
      const used = usage(provider, at);
      if (used.daily + worstCaseUnits > limit.daily) return refuse('over_daily_limit');
      if (used.monthly + worstCaseUnits > limit.monthly) return refuse('over_monthly_limit');
      const reservation = { state: 'reserved' as const, attempts: (existing?.attempts ?? 0) + 1,
        reservedUnits: worstCaseUnits, reservedAt: at.toISOString(), actualUnits: null, settledAt: null, note: null };
      const row = existing ? store.updateLedger(existing.id, reservation) : store.insertLedger({ ...reservation,
        requestKey: key, provider, method, paramsJson: canonicalJson(params), caseId: req.caseId ?? null });
      return { decision: 'reserved', requestKey: key, ledgerId: row.id };
    },
    settle(id, actualUnits) {
      checkUnits(actualUnits);
      const old = pending(id, true);
      const row = store.updateLedger(id, { state: 'settled', actualUnits, settledAt: now().toISOString() });
      return { ...row, overrun: actualUnits > old.reservedUnits };
    },
    release(id) {
      pending(id, true);
      return store.updateLedger(id, { state: 'released', settledAt: now().toISOString() });
    },
    markUnknown(id, note) {
      pending(id, false);
      return store.updateLedger(id, { state: 'unknown', note });
    },
    usage: provider => usage(provider, now()),
  };
}
