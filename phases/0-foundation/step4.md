# Step 4: llm-client

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙** (네트워크는 `src/llm/` 에서만 주입된 `fetch` 로, 원격 전송 차단, API 키)
- `/docs/llm.md` — **모델 설정**, **원격 전송 차단**, **클라이언트**, **JSON 추출**
- `/docs/ARCHITECTURE.md` — **주입**

## 작업

### `src/llm/config.ts`

```ts
export interface ModelConfig {
  id: string; baseUrl: string; model: string; apiKeyEnv?: string; allowRemote: boolean;
  temperature: number; maxTokens: number; timeoutMs: number; jsonMode: 'json_object' | 'none';
  seed?: number; extraBody?: Record<string, unknown>;
}
export class ModelConfigError extends Error {}
export function parseModelsFile(json: unknown): ModelConfig[];
export function isLocalEndpoint(baseUrl: string): boolean;
```

- zod 로 `docs/llm.md` **모델 설정** 표의 타입·기본값·규칙을 그대로 검사한다. `baseUrl` 끝의 `/` 는 모두 떼어 저장한다.
- 최상위와 모델 항목은 `strict` (표에 없는 키는 오류). 오류는 `ModelConfigError`, 검사 순서와 메시지는 **모델 설정** 의 오류 표 그대로.
- `isLocalEndpoint`: **원격 전송 차단** 첫 문단 그대로. URL 이 아니면 `false`.

### `src/llm/client.ts`

`docs/llm.md` **클라이언트** 의 타입·함수 시그니처 그대로 (`Sensitivity`, `ChatMessage`, `CompletionRequest`, `Usage`, `Timings`, `CompletionErrorKind`, `CompletionResult`, `LlmClient`, `createLlmClient`).

- 요청 전 검사 순서: **원격 전송 차단** 표 2 → 3 → `missing_api_key`. 걸리면 `fetch` 를 부르지 않고 `attempts: 0`, `latencyMs: 0`.
- 요청·재시도·응답 처리는 문서 표 그대로. `sleep` 은 주입된 함수만 쓴다.
- 시도마다 새 `AbortSignal.timeout(model.timeoutMs)`. 본문은 `res.text()` 로 읽고, 읽는 중 예외는 fetch 예외와 같이 다룬다.
- 시간 초과 판정: fetch(또는 본문 읽기)가 던진 예외의 `name` 이 `'TimeoutError'` 이거나, 넘긴 `signal` 이 `aborted` 이고 `signal.reason` 의 `name` 이 `'TimeoutError'` 이면 `timeout`.
- `error.message` 는 **클라이언트** 의 오류 메시지 표 그대로.
- 결과와 오류 메시지에 API 키 값을 넣지 않는다.

### `src/llm/json.ts`

```ts
export function extractJsonObject(content: string): { ok: true; value: unknown } | { ok: false; error: string };
```

`docs/llm.md` **JSON 추출** 1~5 그대로.

### `src/llm/index.ts`

공개 항목을 다시 내보낸다.

## 테스트

테스트를 먼저 쓴다. 파일: `src/llm/config.test.ts`, `src/llm/client.test.ts`, `src/llm/json.test.ts`. 실제 네트워크를 쓰지 않는다. `fetch` 는 호출 인자를 기록하고 정해 둔 `Response` 를 돌려주는 가짜, `sleep` 은 대기 시간을 기록하고 바로 끝나는 가짜, `now` 는 호출마다 100ms 증가하는 가짜.

- config
  - 최소 설정(`id`, `baseUrl` 로컬, `model`)에 기본값이 채워진다 (`temperature` 0, `maxTokens` 4096, `timeoutMs` 600000, `jsonMode` `json_object`, `allowRemote` false).
  - `baseUrl` `http://127.0.0.1:8080/v1/` → `http://127.0.0.1:8080/v1`.
  - 오류 (메시지 글자 그대로 또는 표의 접두어 확인): 모델 0개 → `모델이 없다`; `id` 중복 → `id 가 중복된다: a`; `id` 형식 → `설정 형식 오류 models.0.id: ` 로 시작; `baseUrl` 이 `ftp:`; `apiKeyEnv` 소문자; `maxTokens` 0; 모델 항목에 `apiKey` 키 → `설정 형식 오류 ` 로 시작; 최상위에 다른 키; `extraBody` 에 `messages` 키 → `a: extraBody 에 messages 를 넣을 수 없다`; 원격(`https://api.example/v1`)인데 `allowRemote` 없음 → `a: 원격 엔드포인트는 allowRemote: true 가 필요하다`.
  - `isLocalEndpoint`: `http://localhost:1/v1`, `http://127.0.0.1:8080`, `http://[::1]:8080` → `true`; `http://192.168.0.2:8080`, `https://api.example/v1`, `"x"` → `false`.
- client
  - 성공: 요청 URL `<baseUrl>/chat/completions`, 메서드 POST, 본문에 `model`·`messages`·`temperature`·`max_tokens`·`stream: false`·`response_format: { type: 'json_object' }`; `jsonMode: 'none'` 이면 `response_format` 없음; `seed`·`extraBody` 반영. 응답의 `content`, `usage`, `timings` 를 옮긴다. `timings` 일부가 없으면 `null`.
  - `apiKeyEnv: 'TEST_KEY'` + env `{ TEST_KEY: 'k-test' }` → `authorization: Bearer k-test`. env 에 없으면 `missing_api_key`, fetch 호출 0회.
  - 원격 차단: `sensitivity: 'private'` + 원격 모델(`allowRemote: true`) → `blocked_remote`, fetch 0회. `allowRemote: false` 인 원격 설정 객체를 직접 만들어 `fixture` 로 보내도 `blocked_remote`.
  - 재시도: 500 → 500 → 200 이면 `ok`, `attempts` 3, sleep 기록 `[2000, 8000]`; 429 세 번이면 `http` + `status` 429 + 메시지 `HTTP 429`; `new TypeError('fetch failed')` 세 번이면 `network` + `네트워크 오류: fetch failed`; 200 응답의 `text()` 가 예외 → `network` 로 재시도; 400 이면 재시도 없이 `http`; 시도마다 다른 `signal` 객체; `new DOMException('t', 'TimeoutError')` 를 던지는 가짜 fetch → 재시도 없이 `timeout`, fetch 1회. 요청에 `signal` 이 넘어간다.
  - 응답 형식 오류: 본문이 JSON 아님, `choices` 빈 배열, `content` 가 숫자 → `bad_response`, 재시도 없음.
  - `latencyMs` 가 주입한 `now` 차이로 계산된다.
  - 결과 객체를 `JSON.stringify` 한 문자열에 API 키 값이 없다 (성공·실패 모두).
- json: `{"a":1}`; 앞뒤 공백; `{"a":1}\nDone.` → 성공; ```` ```json ```` 울타리; 설명 문장 뒤의 객체(`Here: {"a":1} done`); `<think>…</think>` 뒤 객체; 닫히지 않은 `<think>` → `<think> 가 닫히지 않았다`; `[1,2]` → `JSON 객체를 찾지 못했다`; `null` → 같은 메시지; `}{` → 같은 메시지; 깨진 JSON → `JSON 해석 실패`. `JSON 객체가 아니다` 는 4단계 때문에 나오지 않으므로 테스트하지 않는다.

## 허용 경로

- `src/llm/config.ts`
- `src/llm/config.test.ts`
- `src/llm/client.ts`
- `src/llm/client.test.ts`
- `src/llm/json.ts`
- `src/llm/json.test.ts`
- `src/llm/index.ts`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- 전역 `fetch` 나 `process.env` 를 `src/llm/` 안에서 직접 쓰지 마라. 주입받은 `fetch`·`env` 만 쓴다. 이유: 테스트가 실제 네트워크·실제 키 없이 돌아야 하고, 진입점만 실제 값을 안다.
- 원격 전송 차단을 끄는 옵션·환경 변수를 만들지 마라. 이유: `eval/private/` 의 실제 조사 값이 외부로 나가면 안 된다 (AGENTS.md CRITICAL).
- API 키를 오류 메시지·결과·로그·예외에 넣지 마라. 이유: 결과 파일과 보고서가 디스크에 남는다.
- 시간 초과를 재시도하지 마라. 이유: 큰 로컬 모델은 한 번 요청이 수 분이 걸릴 수 있어 재시도가 24/7 처리량을 크게 깎는다.
- 기존 테스트 파일을 고치지 마라.
