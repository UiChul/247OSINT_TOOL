import { it, expect, vi } from 'vitest';
import { createLlmClient, type CompletionRequest } from './client.js';
import { parseModelsFile } from './config.js';

const model = parseModelsFile({ models: [{ id: 'a', baseUrl: 'http://localhost/v1', model: 'local' }] })[0]!;
const req: CompletionRequest = { sensitivity: 'fixture', messages: [{ role: 'user', content: 'fixture' }] };
const success = { choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 7, completion_tokens: 2 },
  timings: { prompt_ms: 1, prompt_per_second: 2, predicted_ms: 3, predicted_per_second: 4 } };

function harness(serve: typeof globalThis.fetch, env: Record<string, string> = {}) {
  let t = 0;
  const fetch = vi.fn(serve);
  const sleep = vi.fn(async () => {});
  const client = createLlmClient({ fetch, env, sleep, now: () => new Date(t += 100) });
  return { fetch, sleep, client };
}

it('sends the configured body and headers and measures the response', async () => {
  const h = harness(async () => Response.json(success), { TEST_KEY: 'k-test' });
  const result = await h.client.complete({ ...model, apiKeyEnv: 'TEST_KEY', seed: 2, extraBody: { top_k: 3 } }, req);
  const [url, init] = h.fetch.mock.calls[0]!;
  expect(url).toBe(model.baseUrl + '/chat/completions');
  expect(init).toMatchObject({ method: 'POST', redirect: 'error', signal: expect.any(AbortSignal) });
  expect(new Headers(init!.headers).get('authorization')).toBe('Bearer k-test');
  expect(JSON.parse(String(init!.body))).toEqual({ model: 'local', messages: req.messages, temperature: 0, max_tokens: 4096,
    stream: false, response_format: { type: 'json_object' }, seed: 2, top_k: 3 });
  expect(result).toEqual({ ok: true, attempts: 1, content: '{}', latencyMs: 100,
    usage: { promptTokens: 7, completionTokens: 2 }, timings: { promptMs: 1, promptPerSecond: 2, predictedMs: 3, predictedPerSecond: 4 } });
  expect(JSON.stringify(result)).not.toContain('k-test');
});

it.each([
  ['http://localhost/v1?mode=test', 'http://localhost/v1/chat/completions?mode=test'],
  ['http://localhost/v1///?path=%2F&path=x/#section', 'http://localhost/v1/chat/completions?path=%2F&path=x/'],
  ['http://localhost?path=x/', 'http://localhost/chat/completions?path=x/'],
])('appends to the pathname and preserves the query of %s', async (baseUrl, expected) => {
  const configured = parseModelsFile({ models: [{ id: 'a', model: 'local', baseUrl }] })[0]!;
  const h = harness(async () => Response.json(success));
  await h.client.complete(configured, req);
  expect(String(h.fetch.mock.calls[0]![0])).toBe(expected);
});

it('omits optional body fields and incomplete response timings', async () => {
  const h = harness(async () => Response.json({ ...success, timings: { prompt_ms: 4 } }));
  expect(await h.client.complete({ ...model, jsonMode: 'none' }, req)).toMatchObject({ ok: true, timings: null });
  expect(JSON.parse(String(h.fetch.mock.calls[0]![1]!.body))).not.toHaveProperty('response_format');
});

it('blocks remote private data, unapproved remote models and missing keys before any fetch', async () => {
  const h = harness(async () => Response.json(success));
  const remote = { ...model, baseUrl: 'https://api.example/v1', apiKeyEnv: 'TEST_KEY' };
  for (const [m, request, kind] of [
    [{ ...remote, allowRemote: true }, { ...req, sensitivity: 'private' }, 'blocked_remote'],
    [remote, req, 'blocked_remote'], [{ ...model, apiKeyEnv: 'TEST_KEY' }, req, 'missing_api_key'],
  ] as const) expect(await h.client.complete(m, request)).toMatchObject({ ok: false, error: { kind }, attempts: 0, latencyMs: 0 });
  expect(h.fetch).not.toHaveBeenCalled();
});

it('retries transient statuses with a fresh timeout per attempt', async () => {
  let count = 0;
  const h = harness(async () => ++count < 3 ? new Response('', { status: 500 }) : Response.json(success));
  expect(await h.client.complete(model, req)).toMatchObject({ ok: true, attempts: 3 });
  expect(h.sleep.mock.calls).toEqual([[2000], [8000]]);
  expect(new Set(h.fetch.mock.calls.map(([, init]) => init!.signal)).size).toBe(3);
});

it.each([
  [429, 3], [400, 1],
])('handles HTTP %s', async (status, attempts) => {
  const h = harness(async () => new Response('', { status }));
  expect(await h.client.complete(model, req)).toMatchObject({ attempts, error: { kind: 'http', message: 'HTTP ' + status, status } });
});

it.each(['network', 'body', 'timeout'])('handles %s errors', async mode => {
  const h = harness(async () => {
    if (mode === 'timeout') throw new DOMException('t', 'TimeoutError');
    if (mode === 'network') throw new TypeError('fetch failed');
    const res = Response.json({});
    vi.spyOn(res, 'text').mockRejectedValue(new TypeError('fetch failed'));
    return res;
  });
  expect(await h.client.complete(model, req)).toMatchObject(mode === 'timeout'
    ? { attempts: 1, error: { kind: 'timeout' } }
    : { attempts: 3, error: { kind: 'network', message: '네트워크 오류: fetch failed' } });
});

it.each(['not json', '{"choices":[]}', '{"choices":[{"message":{"content":2}}]}'])('rejects malformed response %s', async body => {
  const h = harness(async () => new Response(body));
  expect(await h.client.complete(model, req)).toMatchObject({ attempts: 1, error: { kind: 'bad_response' } });
});

it('redacts keys even when the server or transport repeats credentials', async () => {
  for (const serve of [async () => Response.json({ choices: [{ message: { content: 'k-test' } }] }),
    async () => { throw new Error('transport k-test'); }]) {
    const h = harness(serve, { TEST_KEY: 'k-test' });
    expect(JSON.stringify(await h.client.complete({ ...model, apiKeyEnv: 'TEST_KEY' }, req))).not.toContain('k-test');
  }
});
