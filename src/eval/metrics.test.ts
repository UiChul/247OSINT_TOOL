import { expect, it } from 'vitest';
import type { EvalResultLine } from './runner.js';
import { computeModelMetrics, evaluateCriteria } from './metrics.js';
const line: EvalResultLine = { runId: 'run', modelId: 'a', caseId: 'case', task: 'ads_own_pubid', sensitivity: 'fixture',
  outcome: 'correct', counts: { tp: 1, fp: 0, fn: 0, quoted: 1, unverified: 0 }, latencyMs: 300000,
  timings: null, usage: null, rawContent: null, error: null };

it('filters the model, excludes blocked cases, and averages only valid timings', () => {
  const timings = { predictedPerSecond: 5, predictedMs: 1, promptMs: 1, promptPerSecond: 10 };
  const lines: EvalResultLine[] = [{ ...line, timings, latencyMs: 1000 }, { ...line, latencyMs: 3000, timings: { ...timings, predictedPerSecond: 9 } },
    { ...line, outcome: 'blocked', counts: { tp: 99, fp: 99, unverified: 99 } },
    { ...line, outcome: 'request_failed', counts: { fn: 1 } }, { ...line, modelId: 'other' }];
  const m = computeModelMetrics('a', lines);
  expect(m.tasks.ads_own_pubid).toMatchObject({ total: 4, executed: 3, correct: 2, blocked: 1, accuracy: 2/3 });
  expect(m).toMatchObject({ medianLatencySec: 2, predictedPerSecond: 7, promptPerSecond: 10, adsPrecision: 1, adsRecall: 2/3, unverifiedRate: 0 });
  expect(computeModelMetrics('a', [...lines, { ...line, latencyMs: 5000 }]).medianLatencySec).toBe(3);
  expect(computeModelMetrics('other', []).adsPrecision).toBeNull();
});

it('evaluates all 16 thresholds before rounding and treats missing denominators as insufficient', () => {
  const lines: EvalResultLine[] = Array.from({ length: 20 }, (_, i) => ({
    ...line, task: i < 10 ? 'ads_own_pubid' : 'parking_classify', outcome: i < 8 || i >= 10 ? 'correct' : i === 8 ? 'wrong' : 'format_error',
  }));
  const m = computeModelMetrics('a', lines);
  const { criteria, overall } = evaluateCriteria(m);
  expect(criteria.map(c => [c.name, c.condition])).toEqual([["사례 수 (ads_own_pubid)","≥ 10"],["사례 수 (whois_pre_privacy)","≥ 10"],["사례 수 (privacy_classify)","≥ 10"],["사례 수 (parking_classify)","≥ 10"],["형식","≤ 0.05"],["인용","≤ 0.02"],["ads 정확도","≥ 0.80"],["ads 정밀도","≥ 0.90"],["whois 기록","≥ 0.90"],["whois 등록자","≥ 0.80"],["대행 항목","≥ 0.85"],["대행 거짓 운영자","≤ 0.05"],["대행 고객 번호","≥ 0.80"],["파킹 문서","≥ 0.85"],["파킹 거짓 운영","≤ 0.05"],["속도","≤ 300"]]);
  for (const i of [0, 4, 6, 15]) expect(criteria[i]!.verdict).toBe('통과');
  expect(criteria[8]!.verdict).toBe('자료 부족');
  expect(overall).toBe('미달');
  expect(evaluateCriteria(computeModelMetrics('a', lines.slice(0, 9))).criteria[0]!.verdict).toBe('미달');
  expect(evaluateCriteria({ ...m, formatErrorRate: 0.05001 }).criteria[4]).toMatchObject({ valueText: '0.050', verdict: '미달' });
});

it('passes a model when every task meets its sample size and quality criteria', () => {
  const examples: EvalResultLine[] = [
    line,
    { ...line, task: 'whois_pre_privacy', counts: { records: 2, recordsCorrect: 2, fields: 3, fieldsCorrect: 3, quoted: 3, unverified: 0 } },
    { ...line, task: 'privacy_classify', counts: { items: 2, itemsCorrect: 2, nonOperator: 1, falseOperator: 0, customer: 1, customerHit: 1 } },
    { ...line, task: 'parking_classify', counts: { docs: 2, docsCorrect: 2, nonTarget: 1, falseTarget: 0 } },
  ];
  const lines = examples.flatMap(example => Array.from({ length: 10 }, (_, i) => ({
    ...example, caseId: example.task + '-' + i,
  })));
  const { criteria, overall } = evaluateCriteria(computeModelMetrics('a', lines));
  expect(criteria.every(c => c.verdict === '통과')).toBe(true);
  expect(overall).toBe('통과');
});
