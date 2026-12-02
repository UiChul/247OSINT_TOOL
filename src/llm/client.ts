import { isLocalEndpoint, type ModelConfig } from './config.js';

export type Sensitivity = 'private' | 'fixture';
export interface ChatMessage { role: 'system' | 'user'; content: string }
export interface CompletionRequest { messages: ChatMessage[]; sensitivity: Sensitivity }
export interface Usage { promptTokens: number; completionTokens: number }
export interface Timings { promptMs: number; promptPerSecond: number; predictedMs: number; predictedPerSecond: number }
export type CompletionErrorKind = 'blocked_remote' | 'missing_api_key' | 'timeout' | 'http' | 'network' | 'bad_response';
type CompletionError = { kind: CompletionErrorKind; message: string; status?: number };
export type CompletionResult =
  | { ok: true; content: string; latencyMs: number; attempts: number; usage: Usage | null; timings: Timings | null }
  | { ok: false; error: CompletionError; latencyMs: number; attempts: number };
export interface LlmClient { complete(model: ModelConfig, req: CompletionRequest): Promise<CompletionResult> }

function decode(body: string, latencyMs: number, attempts: number, redact: (s: string) => string): CompletionResult {
  let data;
  try { data = JSON.parse(body); } catch {
    return { ok: false, error: { kind: 'bad_response', message: '응답 형식 오류: JSON 아님' }, latencyMs, attempts };
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    return { ok: false, error: { kind: 'bad_response', message: '응답 형식 오류: content 없음' }, latencyMs, attempts };
  }
  const u = data.usage;
  const t = data.timings;
  const usage = typeof u?.prompt_tokens === 'number' && typeof u.completion_tokens === 'number'
    ? { promptTokens: u.prompt_tokens, completionTokens: u.completion_tokens } : null;
  const timings = t && ['prompt_ms', 'prompt_per_second', 'predicted_ms', 'predicted_per_second'].every(k => typeof t[k] === 'number')
    ? { promptMs: t.prompt_ms, promptPerSecond: t.prompt_per_second, predictedMs: t.predicted_ms, predictedPerSecond: t.predicted_per_second } : null;
  return { ok: true, content: redact(content), latencyMs, attempts, usage, timings };
}

export function createLlmClient(deps: {
  fetch: typeof globalThis.fetch; env: Readonly<Record<string, string | undefined>>;
  now: () => Date; sleep: (ms: number) => Promise<void>;
}): LlmClient {
  return { async complete(model, req) {
    const endpoint = URL.parse(model.baseUrl);
    if (endpoint) {
      endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/chat/completions';
      endpoint.hash = '';
    }
    if ((!endpoint || !isLocalEndpoint(endpoint.href)) && (req.sensitivity === 'private' || model.allowRemote !== true)) {
      return { ok: false, error: { kind: 'blocked_remote', message: '원격 전송 차단' }, attempts: 0, latencyMs: 0 };
    }
    if (!endpoint || !['http:', 'https:'].includes(endpoint.protocol)) {
      return { ok: false, error: { kind: 'network', message: '네트워크 오류: 잘못된 모델 URL' }, attempts: 0, latencyMs: 0 };
    }
    const key = model.apiKeyEnv ? deps.env[model.apiKeyEnv] : undefined;
    if (model.apiKeyEnv && !key) {
      return { ok: false, error: { kind: 'missing_api_key', message: 'API 키 환경 변수가 없다: ' + model.apiKeyEnv }, attempts: 0, latencyMs: 0 };
    }
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (key) headers.authorization = 'Bearer ' + key;
    const redact = (s: string) => key ? s.replaceAll(key, '[redacted]') : s;
    const body = JSON.stringify({ model: model.model, messages: req.messages, temperature: model.temperature,
      max_tokens: model.maxTokens, stream: false, ...(model.jsonMode === 'json_object' && { response_format: { type: 'json_object' } }),
      ...(model.seed !== undefined && { seed: model.seed }), ...model.extraBody });
    const start = deps.now().getTime();
    const elapsed = () => deps.now().getTime() - start;
    for (let attempts = 1; ; attempts++) {
      const signal = AbortSignal.timeout(model.timeoutMs);
      let error: CompletionError;
      let retry: boolean;
      try {
        const res = await deps.fetch(endpoint.href, { method: 'POST', redirect: 'error', body, headers, signal });
        const text = await res.text();
        if (res.ok) return decode(text, elapsed(), attempts, redact);
        error = { kind: 'http', status: res.status, message: 'HTTP ' + res.status };
        retry = res.status === 429 || (res.status >= 500 && res.status <= 599);
      } catch (cause) {
        if ((cause as Error | null)?.name === 'TimeoutError' || (signal.aborted && signal.reason?.name === 'TimeoutError')) {
          error = { kind: 'timeout', message: '시간 초과: ' + model.timeoutMs + 'ms' };
          retry = false;
        } else {
          error = { kind: 'network', message: '네트워크 오류: ' + redact(cause instanceof Error ? cause.message : String(cause)) };
          retry = true;
        }
      }
      if (!retry || attempts === 3) return { ok: false, attempts, latencyMs: elapsed(), error };
      await deps.sleep(attempts === 1 ? 2000 : 8000);
    }
  } };
}
