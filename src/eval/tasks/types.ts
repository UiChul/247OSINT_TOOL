export interface TaskScore { correct: boolean; counts: Record<string, number> }
export type ScoreResult = { ok: true; score: TaskScore } | { ok: false; error: string };
