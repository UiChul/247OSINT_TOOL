import { isLocalEndpoint, type LlmClient, type ModelConfig, type Sensitivity, type Timings, type Usage } from '../llm/index.js';
import type { LoadedCase, TaskId } from './cases.js';
import { buildMessages, emptyScore, scoreContent } from './tasks/index.js';

export type Outcome = 'correct' | 'wrong' | 'format_error' | 'request_failed' | 'blocked';
export const OUTCOME_LABELS: Readonly<Record<Outcome, string>> = {
  correct: '정답', wrong: '오답', format_error: '형식 오류', request_failed: '요청 실패', blocked: '전송 차단',
};
export const RAW_CONTENT_LIMIT = 20000;
export interface EvalResultLine {
  runId: string; modelId: string; caseId: string; task: TaskId; sensitivity: Sensitivity;
  outcome: Outcome; counts: Record<string, number>; latencyMs: number | null;
  usage: Usage | null; timings: Timings | null; error: string | null; rawContent: string | null;
}
export function formatRunId(d: Date): string {
  return d.toISOString().slice(0, 19).replaceAll('-', '').replaceAll(':', '').replace('T', '-');
}
export interface RunEvalInput {
  runId: string; models: readonly ModelConfig[]; cases: readonly LoadedCase[]; client: LlmClient;
  onResult?: (line: EvalResultLine, index: number, total: number) => void;
}

async function runCase(runId: string, model: ModelConfig, loaded: LoadedCase, client: LlmClient): Promise<EvalResultLine> {
  const { case: c, sensitivity } = loaded;
  const line: EvalResultLine = {
    runId, modelId: model.id, caseId: c.id, task: c.task, sensitivity, outcome: 'blocked', counts: {},
    latencyMs: null, usage: null, timings: null, error: '원격 전송 차단', rawContent: null,
  };
  if (sensitivity === 'private' && !isLocalEndpoint(model.baseUrl)) return line;
  const result = await client.complete(model, { messages: buildMessages(c), sensitivity });
  if (!result.ok) {
    if (result.error.kind === 'blocked_remote') return line;
    return { ...line, outcome: 'request_failed', counts: emptyScore(c).counts,
      error: result.error.kind + ': ' + result.error.message, latencyMs: result.latencyMs };
  }
  const score = scoreContent(c, result.content);
  return { ...line, outcome: score.ok ? (score.score.correct ? 'correct' : 'wrong') : 'format_error',
    counts: score.ok ? score.score.counts : emptyScore(c).counts, latencyMs: result.latencyMs,
    usage: result.usage, timings: result.timings, error: score.ok ? null : score.error,
    rawContent: result.content.slice(0, RAW_CONTENT_LIMIT) };
}

export async function runEval({ runId, models, cases, client, onResult }: RunEvalInput): Promise<EvalResultLine[]> {
  const sorted = cases.toSorted((a, b) => a.case.id < b.case.id ? -1 : a.case.id > b.case.id ? 1 : 0);
  const lines: EvalResultLine[] = [];
  const total = models.length * sorted.length;
  for (const model of models) {
    for (const c of sorted) {
      const line = await runCase(runId, model, c, client);
      lines.push(line);
      onResult?.(line, lines.length, total);
    }
  }
  return lines;
}
