# Step 7: eval-runner

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙** (원격 전송 차단, 주입, 사용자 문구는 문서 그대로)
- `/docs/eval/run.md` — **결과 종류 (`outcome`)**, **실행**, **지표**, **통과 기준**, **CLI**, **보고서 (`report.md`)**
- 이전 step 산출물: `src/llm/index.ts` (`ModelConfig`, `ModelConfigError`, `parseModelsFile`, `isLocalEndpoint`, `createLlmClient`, `LlmClient`, `Usage`, `Timings`, `Sensitivity`), `src/eval/cases.ts` (`loadCaseDir`, `LoadedCase`, `TASK_IDS`, `TaskId`), `src/eval/tasks/index.ts` (`buildMessages`, `scoreContent`, `emptyScore`)

## 작업

### `src/eval/runner.ts`

```ts
export type Outcome = 'correct' | 'wrong' | 'format_error' | 'request_failed' | 'blocked';
export const OUTCOME_LABELS: Readonly<Record<Outcome, string>>;   // 정답, 오답, 형식 오류, 요청 실패, 전송 차단
export const RAW_CONTENT_LIMIT = 20000;
export interface EvalResultLine { /* docs/eval/run.md 실행 절의 인터페이스 그대로, 키 순서도 그대로 */ }
export function formatRunId(d: Date): string;   // UTC YYYYMMDD-HHmmss
export interface RunEvalInput {
  runId: string;
  models: readonly ModelConfig[];
  cases: readonly LoadedCase[];
  client: LlmClient;
  onResult?: (line: EvalResultLine, index: number, total: number) => void;   // index 는 1부터
}
export function runEval(input: RunEvalInput): Promise<EvalResultLine[]>;
```

- 순서: `models` 순서대로, 모델마다 사례를 `case.id` 문자열 오름차순(UTF-16 코드 단위 `a < b`, `localeCompare` 아님)으로. 한 번에 요청 하나 (`await` 로 차례대로). 입력 배열을 바꾸지 않는다.
- 사례마다 (**결과 종류** 표 그대로):
  1. `sensitivity === 'private'` 이고 `!isLocalEndpoint(model.baseUrl)` → 클라이언트를 부르지 않고 `blocked`.
  2. `client.complete(model, { messages: buildMessages(c), sensitivity })`.
  3. `ok: false` → `kind === 'blocked_remote'` 면 `blocked`, 아니면 `request_failed` (`error` = `<kind>: <message>`, `counts` = `emptyScore(c).counts`, `latencyMs` = 결과의 값).
  4. `ok: true` → `scoreContent(c, content)`. 실패면 `format_error` (`counts` = `emptyScore(c).counts`), 성공이면 `score.correct` 에 따라 `correct`/`wrong`. `latencyMs`·`usage`·`timings` 는 결과의 값.
- `blocked` 줄: `counts` `{}`, `latencyMs`·`usage`·`timings`·`rawContent` `null`, `error` `원격 전송 차단`.
- `rawContent`: 응답을 받았으면 `content.slice(0, RAW_CONTENT_LIMIT)`, 아니면 `null`. `request_failed` 의 `usage`·`timings` 는 `null`.
- 줄 하나가 끝날 때마다 `onResult` 를 부른 뒤 다음 사례로 간다.

### `src/eval/metrics.ts`

```ts
export interface TaskMetrics {
  task: TaskId; total: number; executed: number; correct: number;
  formatError: number; requestFailed: number; blocked: number; accuracy: number | null;
}
export interface ModelMetrics {
  modelId: string;
  tasks: Readonly<Record<TaskId, TaskMetrics>>;
  formatErrorRate: number | null; unverifiedRate: number | null;
  medianLatencySec: number | null; predictedPerSecond: number | null; promptPerSecond: number | null;
  adsPrecision: number | null; adsRecall: number | null;
  whoisRecordAccuracy: number | null; whoisFieldAccuracy: number | null;
  privacyItemAccuracy: number | null; privacyFalseOperatorRate: number | null; privacyCustomerRecall: number | null;
  parkingDocAccuracy: number | null; parkingFalseTargetRate: number | null;
}
export function computeModelMetrics(modelId: string, lines: readonly EvalResultLine[]): ModelMetrics;   // modelId 의 줄만 쓴다
export type Verdict = '통과' | '미달' | '자료 부족';
export interface CriterionResult { name: string; value: number | null; valueText: string; condition: string; verdict: Verdict }
export function evaluateCriteria(m: ModelMetrics): { criteria: CriterionResult[]; overall: '통과' | '미달' };
```

- 지표는 **지표** 표 그대로. `executed` = `blocked` 가 아닌 줄 수, `total` = 그 과제 줄 수. Σ 는 실행 사례(`blocked` 제외)의 `counts` 합. 분모가 0 이면 `null`.
- 기준은 **통과 기준** 표 순서. 이름: `사례 수 (ads_own_pubid)`, `사례 수 (whois_pre_privacy)`, `사례 수 (privacy_classify)`, `사례 수 (parking_classify)`, `형식`, `인용`, `ads 정확도`, `ads 정밀도`, `whois 기록`, `whois 등록자`, `대행 항목`, `대행 거짓 운영자`, `대행 고객 번호`, `파킹 문서`, `파킹 거짓 운영`, `속도`. `condition` 은 표의 조건 칸 글자 그대로 (`≥ 10`, `≤ 0.05` 등).
- 비교는 반올림하지 않은 값으로 (`≥` 는 `>=`, `≤` 는 `<=`). `value` 가 `null` 이면 `자료 부족`. 사례 수는 `executed` 라 `null` 이 아니다.
- `valueText`: 사례 수는 정수, 속도는 `toFixed(1)`, 나머지 `toFixed(3)`, `null` 은 `-`.
- `overall`: 모든 기준이 `통과` 면 `통과`, 아니면 `미달`.

### `src/eval/report.ts`

```ts
export function buildReport(input: {
  runId: string; casesDir: string; models: readonly ModelConfig[]; lines: readonly EvalResultLine[];
}): string;
```

**보고서 (`report.md`)** 의 형식 그대로 (머리글·표 머리·빈 줄·행 순서·숫자 형식·`null` 표시·표 칸 이스케이프·끝 줄바꿈 하나).

- 요약 표: 모델 × 과제, `total` 이 0 인 과제는 줄을 쓰지 않는다. 칸: 모델 id, task, `executed`, `correct`, 사례 정확도, `formatError`, `requestFailed`, `blocked`.
- 속도·과제별 지표 표: 모델마다 한 줄 (값이 없으면 `-`).
- 통과 기준 표: 모델마다 `evaluateCriteria` 의 기준 줄들, 이어서 `| <모델> | 종합 | - | - | <overall> |`.
- 오답 사례 표: `outcome` 이 `correct` 가 아닌 줄을 `lines` 순서대로. 결과 칸 = `OUTCOME_LABELS`, 사유 = `error ?? '-'`. 하나도 없으면 표 머리 없이 `없음` 한 줄.

### `src/eval/run-cli.ts`

```ts
export interface CliDeps {
  fetch: typeof globalThis.fetch;
  env: Readonly<Record<string, string | undefined>>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  cwd: string;
  stdout: (line: string) => void;   // 줄바꿈 없이 한 줄
  stderr: (line: string) => void;
}
export const USAGE: string;   // docs/eval/run.md 사용법 문구 그대로
export function runCli(argv: readonly string[], deps: CliDeps): Promise<number>;   // 종료 코드
```

- `argv` 는 명령 이름부터 (`['run', '--cases', 'eval/private', ...]`). 상대 경로는 `deps.cwd` 기준으로 푼다. 메시지의 `<폴더>`·`<파일>` 은 사용자가 준 값 그대로.
- 인자 해석 (어기면 사용법 오류):
  - 첫 인자는 `validate` 또는 `run`.
  - 옵션은 `--이름 값` 꼴만 (`--이름=값` 은 모르는 옵션). 값이 없거나 `--` 로 시작하면 값 없음.
  - `validate`: `--cases` 하나만. `run`: `--cases`, `--models` 필수, `--model` 여러 번, `--task`·`--out` 선택. `--model` 밖의 옵션이 두 번 나오면 오류. 명령에 속하지 않는 옵션은 모르는 옵션.
  - `--task` 값이 `TASK_IDS` 에 없으면 오류.
- 흐름과 문구는 **CLI** 출력 문구 표 그대로, 위에서부터:
  1. 사용법 오류 → stderr `USAGE`, 2.
  2. `--cases` 가 없는 폴더(또는 폴더가 아님) → 1.
  3. `loadCaseDir` → 오류 줄들 + `사례 N건 중 M건 오류` (M = 오류가 있는 파일 수). `validate` 는 오류 없으면 stdout `사례 N건 확인: 문제 없음`, 0.
  4. `run`: 모델 파일 읽기 실패 → `파일을 읽을 수 없다`, (앞의 BOM `\uFEFF` 하나를 뗀 뒤) `JSON.parse` 실패 → `JSON 형식 오류`, `parseModelsFile` 의 `ModelConfigError` → 그 메시지. `--model` 마다 설정에 없으면 `없는 모델 <id>` (처음 걸린 것 하나). 고른 모델은 설정 파일 순서를 따르고 같은 `--model` 을 두 번 줘도 한 번.
  5. `--task` 로 사례를 거른다 (검증은 거르기 전 전체에 한다).
  6. `runId = formatRunId(deps.now())`. 출력 폴더 `resolve(cwd, out, runId)` 가 이미 있으면 `출력 폴더가 이미 있다: <path.join(out, runId)>`, 1. 없으면 만든다 (`recursive`).
  7. stdout `실행 <runId>: 모델 N개 × 사례 M건`. `runEval` 의 `onResult` 에서 `results.jsonl` 에 한 줄 덧붙이고(`appendFileSync`) 진행 줄을 찍는다.
  8. `report.md` 를 쓰고 (`casesDir` = `--cases` 값 그대로) `결과: …`, `보고서: …` 두 줄, 0.
- 클라이언트는 `createLlmClient({ fetch, env, now, sleep })` 로 만든다. `deps` 밖의 전역(`process`, 전역 `fetch`, `Date.now`)을 쓰지 않는다.
- `fetch` 의 타입은 `typeof globalThis.fetch` 로 쓴다 (이 파일과 테스트 모두). `typeof fetch` 는 ESLint 의 전역 `fetch` 금지(`eslint.config.js`)에 걸릴 수 있다.

### `src/eval/cli.ts`

진입점. 내보내는 것 없이 실행만 한다.

```ts
process.exitCode = await runCli(process.argv.slice(2), {
  fetch: globalThis.fetch, env: process.env, now: () => new Date(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)), cwd: process.cwd(),
  stdout: (s) => process.stdout.write(s + '\n'), stderr: (s) => process.stderr.write(s + '\n'),
});
```

테스트에서 import 하지 않는다 (import 하면 실행된다).

## 테스트

테스트를 먼저 쓴다. 파일: `src/eval/runner.test.ts`, `src/eval/metrics.test.ts`, `src/eval/report.test.ts`, `src/eval/run-cli.test.ts`. 실제 네트워크·실제 모델 설정(`eval/models.json`)·`eval/private/`·`eval/results/` 를 쓰지 않는다. 임시 폴더는 `fs.mkdtempSync(join(os.tmpdir(), 'osint-eval-'))`.

- runner (가짜 `LlmClient`: 호출 인자를 기록하고 정해 둔 결과를 돌려준다)
  - 모델 2개 × 사례 3건(id 를 뒤섞어 넘김) → 호출 순서가 모델 순 × id 오름차순, `onResult` 의 `index` 1~6, `total` 6. 넘긴 배열은 그대로.
  - `private` 사례 + 원격 모델(`https://api.example/v1`, `allowRemote: true`) → 클라이언트 호출 없음, `blocked` 줄 (`counts` `{}`, `latencyMs` `null`, `error` `원격 전송 차단`). 같은 사례 + 로컬 모델 → 호출되고 요청의 `sensitivity` 가 `private`.
  - 클라이언트가 `blocked_remote` → `blocked`, `latencyMs` `null`.
  - 클라이언트가 `{ kind: 'http', message: 'HTTP 503', status: 503 }` → `request_failed`, `error` `http: HTTP 503`, `counts` = `emptyScore`, `latencyMs` 는 결과 값.
  - 응답 `not json` → `format_error`, `rawContent` `not json`. 정답 JSON → `correct`, 틀린 JSON → `wrong`, `usage`·`timings` 가 옮겨진다.
  - 25000자 응답 → `rawContent` 길이 20000.
  - `formatRunId(new Date('2026-12-02T03:05:09.000Z'))` → `20261202-030509`.
- metrics (줄을 직접 만들어서)
  - `blocked` 는 `executed`·정확도·모든 Σ 에서 빠진다.
  - 지연 중앙값: 홀수 개, 짝수 개(가운데 둘 평균), `request_failed`·`blocked` 제외. tok/s 는 `timings` 가 있는 줄만 평균.
  - 분모 0 → `null` (예: `ads_own_pubid` 줄이 없으면 정밀도 `null`).
  - 경계: 정확도 8/10 → `ads 정확도` `통과`; 형식 오류 1/20 → `형식` `통과`; 지연 중앙값 정확히 300초 → `속도` `통과`; 사례 수 9 → `미달`, 10 → `통과`; `null` → `자료 부족`; 하나라도 `통과` 가 아니면 `overall` `미달`.
  - 기준 이름 16개가 위 순서 그대로, `condition` 이 **통과 기준** 표와 같다.
- report: 모델 2개(하나는 `whois_pre_privacy` 사례 없음), 몇 줄로 만든 보고서 전체가 테스트에 적은 기대 문자열과 같다. 따로: `error` 에 `|` 와 줄바꿈이 있으면 `\|`·공백으로 바뀐다; 모든 줄이 `correct` 면 오답 사례 절이 `없음`; 끝이 `\n` 하나.
- run-cli (모든 `run` 테스트는 `--out <임시 폴더>` 를 준다. 저장소의 `eval/results/` 에 쓰면 안 된다. 가짜 `fetch` 는 요청 본문 user 메시지의 첫 줄로 과제를 구분해 정해 둔 응답을 주고 호출을 기록한다; `now` 는 `2026-12-02T03:15:00.000Z` 고정; stdout·stderr 는 배열에 모은다)
  - 사용법 오류 → 2 + stderr 가 `USAGE` 한 줄: 인자 없음, `foo`, `validate` 만, `validate --cases` (값 없음), `validate --cases x --models y`, `validate --cases=x`, `run --cases x` (`--models` 없음), `run --cases x --models y --task nope`, `--cases` 두 번.
  - 없는 폴더 → 1 + `사례 폴더가 없다: <준 값>`.
  - `validate --cases eval/fixtures` (`cwd` = 저장소 루트) → 0 + `사례 N건 확인: 문제 없음`, N 은 픽스처 `.json` 수.
  - 오류 파일 둘이 있는 임시 폴더 → 1 + `오류 <상대 경로>: <메시지>` 줄들 + 마지막 줄 `사례 N건 중 2건 오류`. `run` 도 같은 출력으로 1, fetch 호출 0.
  - 모델 설정: 없는 파일 / 깨진 JSON / `models: []` / `--model nope` → 1 + 각 문구. 문구는 `모델 설정 오류: ` 로 시작.
  - 정상 실행 (임시 사례 폴더에 ads 1건·parking 1건, 로컬 모델 1개, ads 에는 `not json`, parking 에는 정답 JSON): 0. stdout 이 차례로 `실행 20261202-031500: 모델 1개 × 사례 2건`, `[1/2] local-a ads_own_pubid <id> 형식 오류 0.0초`, `[2/2] local-a parking_classify <id> 정답 0.0초`, `결과: <path.join(out, '20261202-031500', 'results.jsonl')>`, `보고서: <…report.md>`. `results.jsonl` 은 두 줄이고 각 줄이 `JSON.parse` 되며 `runId` 가 같다. `report.md` 는 `# 로컬 LLM 판단 평가 보고서` 로 시작.
  - `--task parking_classify` → 사례 1건만 실행.
  - 같은 `now` 로 두 번 실행 → 두 번째는 1 + `출력 폴더가 이미 있다: …`, fetch 호출 늘지 않음.
  - 원격 차단: `<tmp>/eval/private/parking/<id>.json` (`sensitivity: 'private'`) + 원격 모델(`https://api.example/v1`, `allowRemote: true`, `apiKeyEnv` 와 env 값 있음) → 0, 진행 줄이 `… 전송 차단` 으로 끝나고 fetch 호출 0.
  - 오답·형식 오류만 있어도 종료 코드 0.

## 허용 경로

- `src/eval/runner.ts`
- `src/eval/runner.test.ts`
- `src/eval/metrics.ts`
- `src/eval/metrics.test.ts`
- `src/eval/report.ts`
- `src/eval/report.test.ts`
- `src/eval/run-cli.ts`
- `src/eval/run-cli.test.ts`
- `src/eval/cli.ts`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- 사례를 동시에 실행하지 마라 (`Promise.all` 등). 이유: 로컬 모델 서버는 `-np 1` 로 한 번에 요청 하나만 처리하고, 지연 측정이 겹치면 속도 지표가 틀린다.
- 실행기에서 원격 전송 차단 검사를 빼지 마라. 클라이언트도 막지만 실행기가 먼저 막는다. 이유: 비공개 사례가 원격으로 나가는 것은 되돌릴 수 없다 (AGENTS.md CRITICAL). 두 겹으로 막는다.
- `eval/models.json` 을 만들거나 고치지 마라. 테스트는 임시 폴더에 모델 설정을 쓴다. 이유: 보호 경로이고, 실제 엔드포인트 설정은 사람이 정한다.
- 결과·보고서에 API 키나 환경 변수 값을 넣지 마라. 이유: `eval/results/` 는 디스크에 오래 남는다.
- 출력 폴더가 이미 있으면 덮어쓰거나 이어 쓰지 마라. 이유: 서로 다른 실행의 결과가 섞이면 지표가 틀린다.
- 통과 기준 수치·조건 문구·보고서 머리글을 바꾸지 마라. 이유: `docs/eval/run.md` 가 원본이고 바꾸려면 문서를 먼저 고친다.
- 기존 테스트 파일을 고치지 마라.
