# Step 6: eval-tasks

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙** (LLM 프롬프트는 `docs/eval/tasks.md` 영어 원문 그대로, 원문에 없는 인용 금지)
- `/docs/eval/tasks.md` — **프롬프트** (공통 시스템 프롬프트, 자리표시자 채우기, 과제 템플릿 네 개), **출력 스키마** (실패 사유 문자열 포함), **채점** (과제 네 개와 **실패 사례의 점수**)
- 이전 step 산출물: `src/core/verify.ts` (`verifyQuote`), `src/core/normalize.ts` (`normalizeValue`), `src/llm/index.ts` (`extractJsonObject`, `ChatMessage`), `src/eval/cases.ts` (`EvalCase`, `AdsCase`, `WhoisCase`, `PrivacyCase`, `ParkingCase`, `CaseDocument`, `CaseItem`, `TaskId`, `PRIVACY_KINDS`, `PAGE_STATES`, `formatIssuePath`)

## 작업

### `src/eval/tasks/types.ts`

```ts
export interface TaskScore { correct: boolean; counts: Record<string, number> }
export type ScoreResult = { ok: true; score: TaskScore } | { ok: false; error: string };
```

### `src/eval/tasks/prompts.ts`

```ts
export const SYSTEM_PROMPT: string;
export const TEMPLATES: Readonly<Record<TaskId, string>>;
export type Placeholder = 'SITE' | 'DOMAIN' | 'SITE_HINT' | 'DOCUMENTS' | 'ITEMS';
export function fillTemplate(template: string, values: Partial<Record<Placeholder, string>>): string;
export function renderDocuments(docs: readonly CaseDocument[]): string;
export function renderItems(items: readonly CaseItem[]): string;
```

- `SYSTEM_PROMPT` 와 `TEMPLATES` 는 `docs/eval/tasks.md` 코드 블록의 글자 그대로 (끝 줄바꿈 없음, 줄바꿈은 `\n`). 템플릿 문구를 이 파일 밖에 두지 않는다.
- `fillTemplate`: **자리표시자 채우기** 의 정규식과 치환 함수로 한 번에 바꾼다. 템플릿에 있는 자리표시자의 값이 `values` 에 없으면 `TypeError`.
- `renderDocuments`·`renderItems`: **자리표시자 채우기** 의 형식 그대로. 값을 이스케이프하거나 다듬지 않는다.

### `src/eval/tasks/output.ts`

```ts
export function parseOutput<T>(content: string, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; error: string };
```

`extractJsonObject` 실패 → `JSON 추출 실패: <error>`. 스키마 실패 → `출력 스키마 불일치: <formatIssuePath(첫 issue.path)>: <첫 issue.message>`. **출력 스키마** 의 사유 문자열 표 그대로.

### 과제 파일 네 개

| 파일 | 내보내는 것 |
|---|---|
| `src/eval/tasks/ads-own-pubid.ts` | `AdsOutputSchema`, `type AdsOutput`, `buildAdsMessages(c: AdsCase): ChatMessage[]`, `scoreAds(c: AdsCase, out: AdsOutput): TaskScore`, `emptyAdsScore(c: AdsCase): TaskScore` |
| `src/eval/tasks/whois-pre-privacy.ts` | `WhoisOutputSchema`, `type WhoisOutput`, `buildWhoisMessages`, `scoreWhois`, `emptyWhoisScore` |
| `src/eval/tasks/privacy-classify.ts` | `PrivacyOutputSchema`, `type PrivacyOutput`, `buildPrivacyMessages`, `scorePrivacy`, `emptyPrivacyScore` |
| `src/eval/tasks/parking-classify.ts` | `ParkingOutputSchema`, `type ParkingOutput`, `buildParkingMessages`, `scoreParking`, `emptyParkingScore` |

- 스키마: **출력 스키마** 그대로 (`strict` 아님). enum 은 `PRIVACY_KINDS`, `PAGE_STATES` 를 쓴다.
- 메시지: `[{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: fillTemplate(...) }]`. 자리표시자 값: ads `SITE` = `input.site`; whois·privacy·parking `DOMAIN` = `input.domain`; parking `SITE_HINT` = `input.site_hint`; `DOCUMENTS` = `renderDocuments(input.documents)`; privacy `ITEMS` = `renderItems(input.items)`.
- 채점: **채점** 의 해당 과제 절 그대로. `id` 짝짓기 규칙(처음 것만, 기대에 없는 id 무시, 빠진 id 는 오답)은 모든 과제에 적용한다.
- `counts` 키와 순서 (JSON 출력이 늘 같도록 이 순서로 만든다):

| 과제 | `counts` 키 |
|---|---|
| ads | `tp`, `fp`, `fn`, `quoted`, `unverified` |
| whois | `records`, `recordsCorrect`, `fields`, `fieldsCorrect`, `quoted`, `unverified` |
| privacy | `items`, `itemsCorrect`, `nonOperator`, `falseOperator`, `customer`, `customerHit` |
| parking | `docs`, `docsCorrect`, `nonTarget`, `falseTarget` |

- `empty*Score`: **실패 사례의 점수** 그대로. `correct: false`, 맞은 수 0, ads `fn` = 기대 ID 수, whois `records` = 기대 기록 수·`fields` 3·`fieldsCorrect` 0 (기대가 `null` 인 필드도 0), privacy `items`·`nonOperator`·`customer` 와 parking `docs`·`nonTarget` 은 기대값으로 센 수, 나머지 0.

### `src/eval/tasks/index.ts`

```ts
export function buildMessages(c: EvalCase): ChatMessage[];
export function scoreContent(c: EvalCase, content: string): ScoreResult;   // parseOutput(과제 스키마) → 과제 채점
export function emptyScore(c: EvalCase): TaskScore;
```

`c.task` 로 나눠 위 과제 함수를 부른다. `types.ts`, `prompts.ts`, `output.ts` 의 공개 항목도 다시 내보낸다.

## 테스트

테스트를 먼저 쓴다. 파일: `src/eval/tasks/prompts.test.ts`, `src/eval/tasks/output.test.ts`, `src/eval/tasks/ads-own-pubid.test.ts`, `src/eval/tasks/whois-pre-privacy.test.ts`, `src/eval/tasks/privacy-classify.test.ts`, `src/eval/tasks/parking-classify.test.ts`, `src/eval/tasks/index.test.ts`. 사례는 테스트 안에 가상 값(`*.example`, `pub-0000000000000NNN`)으로 만든다.

- prompts
  - 과제마다: 문서 2개(privacy 는 항목 2개도)인 작은 사례의 `user` 메시지 전체가, 테스트에 `docs/eval/tasks.md` 에서 옮겨 적은 기대 문자열과 같다. `system` 은 공통 시스템 프롬프트 글자 그대로. 끝 줄바꿈 없음.
  - 문서 `text` 에 `{{DOMAIN}}` 이 있으면 그대로 남는다. `text` 의 `$&`, `$1` 도 그대로 남는다.
  - 템플릿에 있는 자리표시자의 값이 없으면 `TypeError`.
  - `renderDocuments` 두 문서 → 블록 사이 빈 줄 하나; `renderItems` → `- i1 [registrant name] Whois Agent` 모양 줄을 `\n` 으로 잇는다.
- output: 깨진 JSON → `JSON 추출 실패: ` 로 시작; `{"own_pub_ids":"x"}` (ads 스키마) → `출력 스키마 불일치: own_pub_ids: ` 로 시작; `{"documents":[{"id":"d1","state":"bogus"}]}` (parking) → `출력 스키마 불일치: documents.0.state: ` 로 시작; 추가 키가 있어도 통과; `<think>…</think>` 뒤 JSON 통과.
- ads (기대 `pub-0000000000000001`, ads.txt 문서에 …001·…002·…003 행과 깨진 행 `google.com, pub-123, DIRECT`, HTML 문서에 `data-ad-client="ca-pub-0000000000000001"`)
  - HTML 인용 + 값 `ca-pub-0000000000000001` → `tp` 1, `fp` 0, `fn` 0, `quoted` 1, `unverified` 0, 정답.
  - 위에 더해 ads.txt 행을 인용한 …002 (원문에 있음) → 검증됨이지만 `fp` 1, 오답.
  - 문서에 없는 인용 → `unverified` 1, `fp` 1; 인용에 없는 값 → `unverified` 1.
  - 깨진 행을 인용하고 값 `pub-123` → 검증됨, 정규화 실패 → `fp` 1, `unverified` 0, 오답.
  - 같은 ID 를 `ca-pub-…001`, `pub-…001` 두 항목으로 → `tp` 1, `quoted` 2, 정답.
  - 인용의 공백·줄바꿈 차이는 검증됨 (`verifyQuote` 규칙).
  - 기대 `[]` + 출력 `[]` → 정답, 모든 수 0. 기대 하나 + 출력 `[]` → `fn` 1, 오답.
- whois (기록 r1 2019 public, r2 2021 public, r3 대행, r4 `REDACTED FOR PRIVACY`; 기대 `record_id` r2)
  - 전부 맞음 → `records` 4, `recordsCorrect` 4, `fields` 3, `fieldsCorrect` 3, 정답.
  - 정규화 비교: r2 원문에 `Registrant Email: Admin@Alpha.EXAMPLE` 와 `Contact: admin@alpha.example` 가 둘 다 있고 기대가 `Admin@Alpha.EXAMPLE` 일 때 출력이 소문자 쪽을 인용해도 맞음. r2 원문 `Registrant Name: Jane   Roe` (공백 여러 개), 기대 `Jane   Roe`, 출력 값 `Jane Roe` + 인용 `Registrant Name: Jane Roe` → 검증됨, 맞음.
  - 기록 하나의 `privacy` 가 틀림 → `recordsCorrect` 3, 오답.
  - 출력 `record_id` r1 (기대 r2) → 오답. 값은 r1 문서로 검증한다 (r2 값을 r1 에 없는 인용으로 내면 `unverified`).
  - 출력 `record_id` `null` 인데 값을 냄 → 그 값마다 `quoted` +1, `unverified` +1. 없는 문서 id 도 같다.
  - 기대 `null` 필드에 출력이 값 → 그 필드 틀림, `quoted` +1.
  - 출력 `records` 에 같은 id 두 번 → 처음 것만; 기대 id 가 출력에 없음 → 그 기록 틀림.
  - 모두 hidden 사례: 기대·출력 `record_id` `null`, 세 필드 `null` → `fieldsCorrect` 3, 정답.
- privacy: 기대 `operator` 1, `proxy_shared` 2, `proxy_customer` 1 사례에서 `proxy_shared` 하나를 `operator`, `proxy_customer` 를 `proxy_shared` 로 낸 출력 → `items` 4, `itemsCorrect` 2, `nonOperator` 3, `falseOperator` 1, `customer` 1, `customerHit` 0, 오답. 기대에 없는 id 는 무시, 중복 id 는 처음 것.
- parking: 기대 `target_site`·`parked`·`for_sale` 에서 `parked` 를 `target_site` 로 낸 출력 → `docs` 3, `docsCorrect` 2, `nonTarget` 2, `falseTarget` 1, 오답. 빠진 id 는 틀림.
- index: 과제마다 `buildMessages` 가 해당 과제 함수와 같은 결과; `scoreContent` 가 형식 오류를 `{ ok: false, error }` 로, 정답 JSON 을 `{ ok: true }` 로; `emptyScore` 가 과제마다 위 규칙의 `counts` (키 순서 포함, `toEqual` 과 `Object.keys` 로 확인).

## 허용 경로

- `src/eval/tasks/types.ts`
- `src/eval/tasks/prompts.ts`
- `src/eval/tasks/prompts.test.ts`
- `src/eval/tasks/output.ts`
- `src/eval/tasks/output.test.ts`
- `src/eval/tasks/ads-own-pubid.ts`
- `src/eval/tasks/ads-own-pubid.test.ts`
- `src/eval/tasks/whois-pre-privacy.ts`
- `src/eval/tasks/whois-pre-privacy.test.ts`
- `src/eval/tasks/privacy-classify.ts`
- `src/eval/tasks/privacy-classify.test.ts`
- `src/eval/tasks/parking-classify.ts`
- `src/eval/tasks/parking-classify.test.ts`
- `src/eval/tasks/index.ts`
- `src/eval/tasks/index.test.ts`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- 프롬프트 문구를 다듬거나, 예시를 더하거나, 한국어로 바꾸지 마라. 이유: 평가 결과는 `docs/eval/tasks.md` 의 프롬프트에 대한 것이어야 하고, 프롬프트를 바꾸려면 문서를 먼저 고친다.
- 인용 검증을 건너뛰거나 느슨하게(대소문자 무시, 부분 일치 추정 등) 하지 마라. `verifyQuote` 만 쓴다. 이유: 원문에 없는 값을 통과시키는 모델을 걸러내는 것이 이 평가의 핵심이다 (AGENTS.md CRITICAL).
- 정규화 전의 값으로 비교하거나, 검증 안 된 값을 정규화해 정답으로 세지 마라. 이유: 정규화는 인용 검증을 통과한 원래 값에만 적용한다 (`docs/eval/tasks.md` **채점**).
- ads 에서 ads.txt 에만 있는 ID 를 사이트 ID 로 보는 규칙을 채점 코드에 넣지 마라. 채점은 기대값과의 비교뿐이다. 이유: 판단은 모델이 하고, 코드는 판단을 재기만 한다.
- `src/eval/tasks/` 에서 파일·네트워크·시계를 쓰지 마라. 이유: 채점은 같은 입력에 같은 결과를 내야 한다.
- 기존 테스트 파일을 고치지 마라.
