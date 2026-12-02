export interface IsoRange { fromIso: string; toIso: string }

const dayMs = 24 * 60 * 60 * 1000;
const kstOffset = 9 * 60 * 60 * 1000;

export function kstDayRange(now: Date): IsoRange {
  const start = Math.floor((now.getTime() + kstOffset) / dayMs) * dayMs - kstOffset;
  return { fromIso: new Date(start).toISOString(), toIso: new Date(start + dayMs).toISOString() };
}

export function kstMonthRange(now: Date): IsoRange {
  const boundary = new Date(now.getTime() + kstOffset);
  boundary.setUTCDate(1);
  boundary.setUTCHours(0, 0, 0, 0);
  const fromIso = new Date(boundary.getTime() - kstOffset).toISOString();
  boundary.setUTCMonth(boundary.getUTCMonth() + 1);
  return { fromIso, toIso: new Date(boundary.getTime() - kstOffset).toISOString() };
}
