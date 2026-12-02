# LLM 런타임과 클라이언트

phase 0 구현 범위: **모델 설정**, **원격 전송 차단**, **클라이언트**, **JSON 추출**. **로컬 서버 준비**는 사람이 하는 작업 안내다.

## 하드웨어 (실측, 2026-12)

설계·구현용 **이 워크스테이션**과 llama-server 가 도는 같은 사내망의 **LLM 워크스테이션**(ADR-012)은 사양이 같다 (2026-12-02, 사용자 확인). 다른 것은 설치 상태뿐이다.

| 항목 | 값 |
|---|---|
| CPU | Intel Xeon w7-3465X, 28코어 56스레드 (AVX-512, AMX 지원) |
| 메모리 | DDR5-4800 32GB × 8 = 256GB, 8채널 (이론 대역폭 약 307GB/s) |
| GPU | NVIDIA T400 4GB (LLM 에 의미 있는 기여 없음) |
| 설치 상태 | 이 워크스테이션에는 LLM 런타임·Docker 없음. WSL2 는 가상화가 꺼져 있어 시작되지 않는다 (`HCS_E_HYPERV_NOT_INSTALLED`). LLM 워크스테이션에는 llama-server + Qwen3-Coder-30B-A3B 설치·구동 확인 (2026-12-02, 사용자) |

CPU 추론은 메모리 대역폭이 생성 속도를 정한다. MoE 모델은 활성 파라미터만 읽으므로 유리하다.

| 후보 | 양자화 | 파일 크기(대략) | 생성 속도 추정 | 비고 |
|---|---|---|---|---|
| Qwen3-Coder-30B-A3B-Instruct | 설치본 | — | 수십 tok/s | 설치됨, 첫 평가 대상. 코드 특화 모델이라 문서 판단 품질은 평가로 확인한다. 생각 모드 없음 |
| Qwen3-30B-A3B 일반 Instruct 계열 | Q8_0 | 약 32GB | 수십 tok/s | 같은 구조의 일반 모델. Coder 와 나란히 평가할 비교 후보 |
| Qwen3-235B-A22B 계열 | Q4_K_M | 약 140GB | 한 자릿수 tok/s | 어려운 판단용 후보 |

추정치는 측정 전 값이다. 실제 선택은 `docs/eval.md` 결과(판단 품질 + 처리량)로 한다. 이후 나온 모델도 같은 평가로 비교한다.

## 로컬 서버 준비 (사람 작업)

LLM 워크스테이션에서 한다. 평가 CLI 도 같은 PC 에서 돌리므로 서버는 `127.0.0.1` 에만 연다.

1. llama.cpp Windows CPU 빌드(`llama-server.exe`)를 받는다.
2. GGUF 모델 파일을 받는다.
3. 실행 (예):
   ```
   llama-server -m <모델.gguf> --host 127.0.0.1 --port 8080 -c 32768 -t 28 -np 1 --jinja
   ```
   - `--host 127.0.0.1`: 외부에 열지 않는다.
   - `-c 32768`: WHOIS 이력 30건 이상이 들어가는 맥락 길이. 넘치면 서버가 오류를 돌려주고 평가에 `request_failed` 로 남는다.
   - `-t 28`: 물리 코어 수. `-np 1`: 동시 요청 1개 (24/7 처리량은 순차 실행 기준으로 잰다).
4. `eval/models.json` 의 `baseUrl` 을 `http://127.0.0.1:8080/v1` 로 둔다.

24/7 상주(서비스 등록)는 phase 5 다.

## 모델 설정

파일: `eval/models.json` (git 포함, 비밀값 없음).

```json
{
  "models": [
    {
      "id": "qwen3-coder-30b-a3b",
      "baseUrl": "http://127.0.0.1:8080/v1",
      "model": "qwen3-coder-30b-a3b"
    }
  ]
}
```

생각 모드가 있는 모델(생각 모드를 켜고 끄는 Qwen3 첫 판 등)을 더할 때는 그 항목에 `"extraBody": { "chat_template_kwargs": { "enable_thinking": false } }` 를 넣는다. 서버 하나에 모델 하나만 띄우므로, 모델을 바꿔 평가할 때는 서버를 그 모델로 다시 띄우고 `--model <id>` 로 하나씩 돌린다.

| 필드 | 타입 | 기본값 | 규칙 |
|---|---|---|---|
| `id` | string | (필수) | `/^[a-z0-9][a-z0-9._-]{0,63}$/`, 파일 안에서 유일 |
| `baseUrl` | string | (필수) | `http:` 또는 `https:` URL. 경로 끝의 `/`를 떼고 쿼리 문자열은 보존한다 |
| `model` | string | (필수) | 요청 본문의 `model` |
| `apiKeyEnv` | string | 없음 | 환경 변수 이름 `/^[A-Z_][A-Z0-9_]*$/`. 값 자체를 설정 파일에 넣지 않는다 |
| `allowRemote` | boolean | `false` | 로컬이 아닌 `baseUrl` 이면 `true` 여야 한다 |
| `temperature` | number | `0` | 0~2 |
| `maxTokens` | integer | `4096` | 1~32768 |
| `timeoutMs` | integer | `600000` | 1000~3600000 |
| `jsonMode` | `"json_object"` \| `"none"` | `"json_object"` | `json_object` 면 `response_format: { "type": "json_object" }` 를 보낸다 |
| `seed` | integer | 없음 | 있으면 요청 본문 `seed` |
| `extraBody` | object | 없음 | 요청 본문에 마지막으로 합친다. 키 `model`, `messages`, `stream` 이 있으면 설정 오류 |

`parseModelsFile(json: unknown): ModelConfig[]` 는 zod 로 검사하고 기본값을 채운다. 최상위 객체(`{ models: [...] }`)와 모델 항목은 `strict` 다: 표에 없는 키(예: `apiKey`)가 있으면 오류. 오류는 `ModelConfigError` 이고, 아래 순서로 처음 걸린 것 하나의 메시지를 쓴다.

| 순서 | 조건 | 메시지 |
|---|---|---|
| 1 | zod 검사 실패 | `설정 형식 오류 <첫 issue.path 를 . 로 이은 것, 비었으면 $>: <issue.message>` (path 에 `models.<위치>` 가 들어간다) |
| 2 | 모델 0개 | `모델이 없다` |
| 3 | 같은 `id` 가 둘 이상 | `id 가 중복된다: <id>` |
| 4 | (모델 순서대로) `extraBody` 에 금지 키 | `<id>: extraBody 에 <키> 를 넣을 수 없다` |
| 5 | (모델 순서대로) 원격인데 `allowRemote` 가 `true` 가 아님 | `<id>: 원격 엔드포인트는 allowRemote: true 가 필요하다` |

## 원격 전송 차단

로컬 엔드포인트: `new URL(baseUrl).hostname` 이 `localhost`, `127.0.0.1`, `[::1]` 중 하나. 그 밖은 모두 원격이다 (사설망 주소도 원격으로 본다).

| 순서 | 조건 | 처리 |
|---|---|---|
| 1 | 설정 파일에서 원격 엔드포인트인데 `allowRemote` 가 `true` 가 아님 | `parseModelsFile` 이 `ModelConfigError` |
| 2 | 요청의 `sensitivity` 가 `private` 이고 원격 엔드포인트 | fetch 를 부르지 않고 `blocked_remote` 오류 결과 |
| 3 | 원격 엔드포인트이고 모델 설정의 `allowRemote` 가 `true` 가 아님 (설정 파일을 거치지 않고 만든 설정) | fetch 를 부르지 않고 `blocked_remote` 오류 결과 |

평가 실행기는 모델의 기본 URL을 먼저 검사한다. 클라이언트는 실제로 전송할 URL의 호스트에 같은 규칙을 적용하고 HTTP 리다이렉트를 차단한다.

## 클라이언트

```ts
type Sensitivity = 'private' | 'fixture';
interface ChatMessage { role: 'system' | 'user'; content: string }
interface CompletionRequest { messages: ChatMessage[]; sensitivity: Sensitivity }
interface Usage { promptTokens: number; completionTokens: number }
interface Timings { promptMs: number; promptPerSecond: number; predictedMs: number; predictedPerSecond: number }
type CompletionErrorKind = 'blocked_remote' | 'missing_api_key' | 'timeout' | 'http' | 'network' | 'bad_response';
type CompletionResult =
  | { ok: true; content: string; latencyMs: number; attempts: number; usage: Usage | null; timings: Timings | null }
  | { ok: false; error: { kind: CompletionErrorKind; message: string; status?: number };
      latencyMs: number; attempts: number };

interface LlmClient { complete(model: ModelConfig, req: CompletionRequest): Promise<CompletionResult> }
function createLlmClient(deps: {
  fetch: typeof fetch;
  env: Readonly<Record<string, string | undefined>>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
}): LlmClient;
```

요청:

- 기본 URL의 경로 끝에 `/chat/completions`를 붙이고 쿼리를 보존하며 프래그먼트를 제거해 POST한다. 예를 들어 `/v1/?mode=test`의 요청 경로와 쿼리는 `/v1/chat/completions?mode=test`다. 헤더는 `content-type: application/json`이다. `apiKeyEnv`가 있으면 `authorization: Bearer <env 값>`을 붙인다. 환경 변수가 없거나 빈 문자열이면 fetch 없이 `missing_api_key`를 돌려준다.
- 본문: `{ model, messages, temperature, max_tokens, stream: false }` + (`jsonMode` 가 `json_object` 면 `response_format`) + (`seed` 있으면 `seed`) + `extraBody`.
- 시간 제한: 시도마다 새 `AbortSignal.timeout(timeoutMs)` 를 `signal` 로 넘긴다. 그 신호로 중단되면 `timeout`.
- 응답 본문은 `res.text()` 로 읽는다. 본문 읽기 중 예외는 fetch 예외와 같게 다룬다 (시간 초과면 `timeout`, 그 밖은 `network` 로 재시도). 읽은 문자열을 `JSON.parse` 하다 실패하면 `bad_response`.
- 오류 메시지·결과·로그에 API 키를 넣지 않는다.

오류 메시지 (`error.message`, 결과 파일과 보고서에 그대로 남는다):

| kind | 메시지 |
|---|---|
| `blocked_remote` | `원격 전송 차단` |
| `missing_api_key` | `API 키 환경 변수가 없다: <apiKeyEnv>` (변수 이름만, 값은 넣지 않는다) |
| `timeout` | `시간 초과: <timeoutMs>ms` |
| `http` | `HTTP <status>` |
| `network` | `네트워크 오류: <예외의 message>` |
| `bad_response` | 본문이 JSON 아님 → `응답 형식 오류: JSON 아님`, content 가 문자열 아님 → `응답 형식 오류: content 없음` |

재시도:

| 상황 | 재시도 |
|---|---|
| fetch 예외(시간 초과 제외) | 함 |
| HTTP 429, 500~599 | 함 |
| 시간 초과 | 안 함 → `timeout` |
| 그 밖의 HTTP 4xx | 안 함 → `http` (`status` 포함) |
| 응답 형식 오류 | 안 함 → `bad_response` |

- 최대 시도 3회. 두 번째 시도 전 `sleep(2000)`, 세 번째 시도 전 `sleep(8000)`. 다 실패하면 마지막 오류 종류(`network` 또는 `http`)를 돌려준다.
- `latencyMs` = 첫 시도 직전 `now()` 부터 마지막 응답(또는 실패) 직후 `now()` 까지 밀리초. 재시도 대기를 포함한다.

응답:

- HTTP 200 본문이 JSON 이 아니거나 `choices[0].message.content` 가 문자열이 아니면 `bad_response`.
- `usage.prompt_tokens`, `usage.completion_tokens` 가 둘 다 숫자면 `usage`, 아니면 `null`.
- llama-server 의 `timings.prompt_ms`, `timings.prompt_per_second`, `timings.predicted_ms`, `timings.predicted_per_second` 가 모두 숫자면 `timings`, 아니면 `null`.

## JSON 추출

`extractJsonObject(content: string): { ok: true; value: unknown } | { ok: false; error: string }` (`src/llm/json.ts`).

실패 메시지는 단계별로 `<think> 가 닫히지 않았다`, `JSON 객체를 찾지 못했다`, `JSON 해석 실패`, `JSON 객체가 아니다` 다.

1. `<think>` 가 있으면: 그 뒤에 `</think>` 가 없으면 실패. 있으면 첫 `<think>` 부터 첫 `</think>` 끝까지 지운다.
2. trim.
3. ```` ``` ```` 로 시작하면 첫 줄을 지우고, 끝이 ```` ``` ```` 면 그것도 지운 뒤 trim.
4. 첫 `{` 부터 마지막 `}` 까지 자른다 (`{"a":1}\nDone.` 처럼 객체 뒤에 문장이 붙어도 된다). `{` 가 없거나 마지막 `}` 가 첫 `{` 보다 앞이면 실패.
5. `JSON.parse`. 예외면 실패. 결과가 객체(배열·null 아님)가 아니면 실패.
