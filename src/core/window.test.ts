import { expect, it } from 'vitest';
import { kstDayRange, kstMonthRange } from './window.js';

it.each([
  ['2026-11-30T14:59:59.999Z', '2026-11-29', '2026-11-30', '2026-10-31', '2026-11-30'],
  ['2026-11-30T15:00:00.000Z', '2026-11-30', '2026-12-01', '2026-11-30', '2026-12-31'],
  ['2026-12-01T14:59:59.999Z', '2026-11-30', '2026-12-01', '2026-11-30', '2026-12-31'],
  ['2026-12-01T15:00:00.000Z', '2026-12-01', '2026-12-02', '2026-11-30', '2026-12-31'],
  ['2026-12-31T15:00:00.000Z', '2026-12-31', '2027-01-01', '2026-12-31', '2027-01-31'],
  ['2027-01-01T15:00:00.000Z', '2027-01-01', '2027-01-02', '2026-12-31', '2027-01-31'],
  ['2028-02-10T00:00:00.000Z', '2028-02-09', '2028-02-10', '2028-01-31', '2028-02-29'],
  ['2028-02-29T15:00:00.000Z', '2028-02-29', '2028-03-01', '2028-02-29', '2028-03-31'],
])('uses KST calendar day and month boundaries at %s', (iso, day, nextDay, month, nextMonth) => {
  const at = new Date(iso);
  const range = (a: string, b: string) => ({ fromIso: a + 'T15:00:00.000Z', toIso: b + 'T15:00:00.000Z' });
  expect(kstDayRange(at)).toEqual(range(day, nextDay));
  expect(kstMonthRange(at)).toEqual(range(month, nextMonth));
  expect(at.toISOString()).toBe(iso);
});
