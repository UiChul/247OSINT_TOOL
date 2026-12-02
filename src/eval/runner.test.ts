import { expect, it, vi } from 'vitest';
import { parseModelsFile, type CompletionResult, type LlmClient } from '../llm/index.js';
import type { LoadedCase } from './cases.js';
import { emptyScore } from './tasks/index.js';
import { runEval, formatRunId } from './runner.js';
const models = parseModelsFile({ models: ['a','b'].map(id => ({ id, model: id, baseUrl: 'http://localhost' })) });
const c: LoadedCase = { file: 'c.json', sensitivity: 'fixture', case: { id: 'c', task: 'ads_own_pubid', sensitivity: 'fixture',
  input: { site: 'a.example', documents: [{ id: 'd', label: 'main page', text: 'demo' }] }, expected: { own_pub_ids: [] } } };
const success: CompletionResult = { ok: true, attempts: 1, latencyMs: 250, content: '{"own_pub_ids":[]}', usage: { promptTokens: 8, completionTokens: 2 },
  timings: { predictedPerSecond: 5, predictedMs: 20, promptPerSecond: 10, promptMs: 30 } };
it('runs in model then case order and notifies after each sequential call', async () => {
  const cases = ['z','a','b'].map(id => ({ ...c, case: { ...c.case, id } }));
  let active = 0;
  const complete = vi.fn<LlmClient['complete']>(async () => {
    expect(++active).toBe(1);
    await Promise.resolve();
    active--;
    return success;
  });
  const onResult = vi.fn();
  const rows = await runEval({ runId: 'run', models, cases, client: { complete }, onResult });
  expect(rows.map(r => r.modelId + r.caseId)).toEqual(['aa','ab','az','ba','bb','bz']);
  expect(complete.mock.calls.map(([m]) => m.id)).toEqual(['a','a','a','b','b','b']);
  expect(onResult.mock.calls.map(([,i,t]) => [i,t])).toEqual([1,2,3,4,5,6].map(i => [i,6]));
  expect(cases.map(c => c.case.id)).toEqual(['z','a','b']);
  expect(formatRunId(new Date('2026-12-02T03:05:09.000Z'))).toBe('20261202-030509');
});
it('blocks remote private data before the client and forwards sensitivity locally', async () => {
  const complete = vi.fn<LlmClient['complete']>(async () => success);
  const remote = { ...models[0]!, allowRemote: true, baseUrl: 'https://api.example/v1' };
  const rows = await runEval({ runId: 'r', models: [remote, models[1]!], cases: [{ ...c, sensitivity: 'private' }], client: { complete } });
  expect(complete).toHaveBeenCalledTimes(1);
  expect(complete.mock.calls[0]![1].sensitivity).toBe('private');
  expect(rows[0]).toMatchObject({ outcome: 'blocked', counts: {}, latencyMs: null, usage: null, timings: null, rawContent: null, error: '원격 전송 차단' });
});

it('records conflicting labels for the same snapshot as a format error with no partial credit', async () => {
  const sample: LoadedCase = { ...c, case: {
    id: 'parking', task: 'parking_classify', sensitivity: 'fixture',
    input: { domain: 'a.example', site_hint: 'catalog', documents: [{ id: 'd', label: 'snapshot', text: 'for sale' }] },
    expected: { documents: [{ id: 'd', state: 'for_sale' }] },
  } };
  const content = '{"documents":[{"id":"d","state":"for_sale"},{"id":"d","state":"target_site"}]}';
  const client = { complete: async () => ({ ...success, content }) };
  const [line] = await runEval({ runId: 'r', cases: [sample], models: [models[0]!], client });
  expect(line).toMatchObject({ outcome: 'format_error', error: '출력 ID 불일치: documents',
    counts: emptyScore(sample.case).counts, rawContent: content });
});
it('preserves response metadata and scores each outcome', async () => {
  for (const [result, outcome] of [
    [{ ok: false, error: { kind: 'blocked_remote', message: 'blocked' }, attempts: 0, latencyMs: 0 }, 'blocked'],
    [{ ok: false, error: { kind: 'http', message: 'HTTP 503', status: 503 }, attempts: 3, latencyMs: 15 }, 'request_failed'],
    [{ ...success, content: 'not json' }, 'format_error'], [success, 'correct'],
    [{ ...success, content: '{"own_pub_ids":[{"quote":"none","value":"x"}]}' }, 'wrong'],
    [{ ...success, content: 'a'.repeat(25000) }, 'format_error'],
  ] as const) {
    const [row] = await runEval({ runId: 'r', cases: [c], models: [models[0]!], client: { complete: async () => result } });
    expect(row?.outcome).toBe(outcome);
    if (result.ok) expect(row).toMatchObject({ rawContent: result.content.slice(0,20000), usage: result.usage, timings: result.timings });
    if (outcome === 'blocked') expect(row?.latencyMs).toBeNull();
    if (outcome === 'format_error' || outcome === 'request_failed') expect(row?.counts).toEqual(emptyScore(c.case).counts);
    if (outcome === 'request_failed') expect(row).toMatchObject({ error: 'http: HTTP 503', latencyMs: 15 });
  }
});
