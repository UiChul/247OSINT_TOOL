import { TASK_IDS, type TaskId } from './cases.js';
import type { EvalResultLine } from './runner.js';

export interface TaskMetrics {
  task: TaskId; total: number; executed: number; correct: number;
  formatError: number; requestFailed: number; blocked: number; accuracy: number | null;
}
export interface ModelMetrics {
  modelId: string; tasks: Readonly<Record<TaskId, TaskMetrics>>;
  formatErrorRate: number | null; unverifiedRate: number | null;
  medianLatencySec: number | null; predictedPerSecond: number | null; promptPerSecond: number | null;
  adsPrecision: number | null; adsRecall: number | null; whoisRecordAccuracy: number | null; whoisFieldAccuracy: number | null;
  privacyItemAccuracy: number | null; privacyFalseOperatorRate: number | null; privacyCustomerRecall: number | null;
  parkingDocAccuracy: number | null; parkingFalseTargetRate: number | null;
}

function ratio(n: number, d: number): number | null { return d === 0 ? null : n / d; }

export function computeModelMetrics(modelId: string, lines: readonly EvalResultLine[]): ModelMetrics {
  const rows = lines.filter(r => r.modelId === modelId);
  const executed = rows.filter(r => r.outcome !== 'blocked');
  const tasks = {} as Record<TaskId, TaskMetrics>;
  for (const task of TASK_IDS) {
    const group = rows.filter(r => r.task === task);
    const count = (outcome: EvalResultLine['outcome']) => group.filter(r => r.outcome === outcome).length;
    const correct = count('correct');
    const blocked = count('blocked');
    const executed = group.length - blocked;
    tasks[task] = { task, total: group.length, executed, correct, formatError: count('format_error'),
      requestFailed: count('request_failed'), blocked, accuracy: ratio(correct, executed) };
  }
  const sum = (key: string, task?: TaskId) => executed.reduce((n, r) =>
    n + (task === undefined || r.task === task ? r.counts[key] ?? 0 : 0), 0);
  const rate = (task: TaskId, n: string, d: string) => ratio(sum(n, task), sum(d, task));
  const latencies = executed.flatMap(r => r.outcome === 'request_failed' || r.latencyMs === null ? [] : [r.latencyMs]).sort((a,b) => a-b);
  const len = latencies.length;
  const medianLatencySec = len ? (latencies[Math.floor((len - 1) / 2)]! + latencies[Math.floor(len / 2)]!) / 2000 : null;
  const timings = executed.flatMap(r => r.timings ? [r.timings] : []);
  const mean = (key: 'predictedPerSecond' | 'promptPerSecond') => ratio(timings.reduce((n, t) => n + t[key], 0), timings.length);
  const tp = sum('tp', 'ads_own_pubid');
  return { modelId, tasks, formatErrorRate: ratio(executed.filter(r => r.outcome === 'format_error').length, executed.length),
    unverifiedRate: ratio(sum('unverified'), sum('quoted')), medianLatencySec,
    predictedPerSecond: mean('predictedPerSecond'), promptPerSecond: mean('promptPerSecond'),
    adsPrecision: ratio(tp, tp + sum('fp', 'ads_own_pubid')), adsRecall: ratio(tp, tp + sum('fn', 'ads_own_pubid')),
    whoisRecordAccuracy: rate('whois_pre_privacy', 'recordsCorrect', 'records'), whoisFieldAccuracy: rate('whois_pre_privacy', 'fieldsCorrect', 'fields'),
    privacyItemAccuracy: rate('privacy_classify', 'itemsCorrect', 'items'), privacyFalseOperatorRate: rate('privacy_classify', 'falseOperator', 'nonOperator'),
    privacyCustomerRecall: rate('privacy_classify', 'customerHit', 'customer'), parkingDocAccuracy: rate('parking_classify', 'docsCorrect', 'docs'),
    parkingFalseTargetRate: rate('parking_classify', 'falseTarget', 'nonTarget') };
}

export type Verdict = '통과' | '미달' | '자료 부족';
export interface CriterionResult { name: string; value: number | null; valueText: string; condition: string; verdict: Verdict }
export function evaluateCriteria(m: ModelMetrics): { criteria: CriterionResult[]; overall: '통과' | '미달' } {
  function criterion(name: string, value: number | null, operator: '≥' | '≤', limit: string, digits = 3): CriterionResult {
    const passed = value !== null && (operator === '≥' ? value >= Number(limit) : value <= Number(limit));
    return { name, value, valueText: value?.toFixed(digits) ?? '-', condition: operator + ' ' + limit,
      verdict: value === null ? '자료 부족' : passed ? '통과' : '미달' };
  }
  const criteria = [
    ...TASK_IDS.map(task => criterion('사례 수 (' + task + ')', m.tasks[task].executed, '≥', '10', 0)),
    criterion('형식', m.formatErrorRate, '≤', '0.05'),
    criterion('인용', m.unverifiedRate, '≤', '0.02'),
    criterion('ads 정확도', m.tasks.ads_own_pubid.accuracy, '≥', '0.80'),
    criterion('ads 정밀도', m.adsPrecision, '≥', '0.90'),
    criterion('whois 기록', m.whoisRecordAccuracy, '≥', '0.90'),
    criterion('whois 등록자', m.whoisFieldAccuracy, '≥', '0.80'),
    criterion('대행 항목', m.privacyItemAccuracy, '≥', '0.85'),
    criterion('대행 거짓 운영자', m.privacyFalseOperatorRate, '≤', '0.05'),
    criterion('대행 고객 번호', m.privacyCustomerRecall, '≥', '0.80'),
    criterion('파킹 문서', m.parkingDocAccuracy, '≥', '0.85'),
    criterion('파킹 거짓 운영', m.parkingFalseTargetRate, '≤', '0.05'),
    criterion('속도', m.medianLatencySec, '≤', '300', 1),
  ];
  return { criteria, overall: criteria.every(c => c.verdict === '통과') ? '통과' : '미달' };
}
