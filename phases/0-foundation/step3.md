# Step 3: gate

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙** (의존 방향 `gate → store, core`)
- `/docs/gate.md` — 전체 (**요청 키**, **장부 상태**, **한도**, **판정 순서**, **API**)
- `/docs/pivot-model.md` — **이벤트와 감사 해시 체인** (`canonicalJson`, 장부 이벤트)
- 이전 step 산출물: `src/core/hash.ts`, `src/store/index.ts` (`Store`, `LedgerEntry`, `LedgerNotFoundError`)

## 작업

### `src/core/window.ts`

```ts
export interface IsoRange { fromIso: string; toIso: string }   // [from, to), UTC ISO
export function kstDayRange(now: Date): IsoRange;
export function kstMonthRange(now: Date): IsoRange;
```

KST = UTC+9 고정 (일광 절약 없음). `docs/gate.md` **한도** 의 두 예를 그대로 만족해야 한다.

### `src/core/request-key.ts`

```ts
export interface RequestKeyInput { provider: string; method: string; params: Record<string, unknown>; caseId?: string }
export function requestKey(input: RequestKeyInput): string;
```

`docs/gate.md` **요청 키** 공식 그대로.

### `src/gate/gate.ts`

```ts
export type GateLimits = Readonly<Record<string, { daily: number; monthly: number }>>;
export interface ReserveRequest { provider: string; method: string; params: Record<string, unknown>; caseId?: string; worstCaseUnits: number }
export type ReserveDecision = 'reserved' | 'duplicate' | 'unsettled' | 'unknown_provider' | 'over_daily_limit' | 'over_monthly_limit';
export interface ReserveResult { decision: ReserveDecision; requestKey: string; ledgerId?: string }
export interface Gate { /* docs/gate.md API 그대로 */ }
export class InvalidTransitionError extends Error {}
export function createGate(deps: { store: Store; now: () => Date; limits: GateLimits }): Gate;
```

- `reserve`: `worstCaseUnits` 가 0 이상 정수가 아니면 `RangeError`. **판정 순서** 표를 위에서부터 적용한다. `reserved` 가 아닌 결정은 `store.appendEvent('gate_refused', { provider, method, requestKey, decision })`.
  - 새 키 → `store.insertLedger({ requestKey, provider, method, paramsJson: canonicalJson(params), caseId: caseId ?? null, state: 'reserved', attempts: 1, reservedUnits: worstCaseUnits, actualUnits: null, reservedAt: now().toISOString(), settledAt: null, note: null })`.
  - `released` 키 → `store.updateLedger` 로 **장부 상태** 표의 `released → reserved` 행대로.
- `settle`: `actualUnits` 가 0 이상 정수가 아니면 `RangeError`. `reserved`·`unknown` 에서만 허용, 아니면 `InvalidTransitionError`. `settledAt` = `now().toISOString()`. 돌려주는 값의 `overrun` = `actualUnits > reservedUnits`.
- `release`: `reserved`·`unknown` 에서만. `markUnknown`: `reserved` 에서만 (`note` 저장).
- 없는 `ledgerId` → `LedgerNotFoundError` (store 의 것을 그대로).
- `usage(provider)`: `kstDayRange(now())`, `kstMonthRange(now())` 로 `store.sumLedgerUnits`.

### `src/gate/index.ts`

`gate.ts` 의 공개 항목을 다시 내보낸다.

## 테스트

테스트를 먼저 쓴다. 파일: `src/core/window.test.ts`, `src/core/request-key.test.ts`, `src/gate/gate.test.ts`.

- window: `docs/gate.md` 의 두 예; 연말 경계 `2026-12-31T15:00:00.000Z` → 한 달 `2026-12-31T15:00:00.000Z` ~ `2027-01-31T15:00:00.000Z`; 윤년 2월 `2028-02-10T00:00:00.000Z` → 한 달 `2028-01-31T15:00:00.000Z` ~ `2028-02-29T15:00:00.000Z`; 입력 `Date` 를 바꾸지 않는다.
- request-key: 키 순서만 다른 `params` → 같은 키; `caseId` 생략과 `caseId: undefined` → 같은 키; 값 하나 다름 → 다른 키; 결과가 64자 소문자 16진.
- gate (store 는 `openStore({ dbPath: ':memory:', evidenceDir: join(os.tmpdir(), 'osint-gate-unused'), now, newId })`, limits `{ 'test-provider': { daily: 100, monthly: 300 } }`):
  - 판정 순서 표의 각 행을 하나씩: `unknown_provider`; 정산된 같은 키 → `duplicate` + `ledgerId`; `reserved` 인 같은 키 → `unsettled`; `unknown` 인 같은 키 → `unsettled`; 하루 90 사용 중 `worstCaseUnits` 11 → `over_daily_limit`, 10 → `reserved`; KST 2026-12-02, 12-03, 12-04 에 서로 다른 `params` 로 100씩 예약한 뒤 KST 12-05 에 `worstCaseUnits` 1 → `over_monthly_limit` (시각은 주입한 `now` 로 바꾼다).
  - 거절 결정마다 `gate_refused` 이벤트가 생기고 장부는 바뀌지 않는다: 그 거절로 새 `ledger_reserved` 이벤트가 없고 (`store.listEvents()`), 처음 보는 키가 거절됐으면 `store.getLedgerByKey(requestKey)` 가 `undefined`.
  - `released` 키 재예약 → 같은 `ledgerId`, `attempts` 2, `actualUnits`·`settledAt`·`note` `null`.
  - 사용량: `reserved` 10 + `settled`(예약 10, 실제 4) + `released` 10 + `unknown` 5 → 하루 사용량 19.
  - 전이: `settle` 후 `settle`/`release`/`markUnknown` → `InvalidTransitionError`; `unknown` 에서 `settle`·`release` 가능; `released` 에서 `markUnknown` → `InvalidTransitionError`; `settle(id, 12)` (예약 10) → `overrun: true`.
  - `RangeError`: `worstCaseUnits` `-1`, `1.5`; `actualUnits` `-1`.
  - 감사 체인: 위 동작 뒤 `store.verifyAuditChain()` → `{ ok: true }`.

## 허용 경로

- `src/core/window.ts`
- `src/core/window.test.ts`
- `src/core/request-key.ts`
- `src/core/request-key.test.ts`
- `src/gate/gate.ts`
- `src/gate/gate.test.ts`
- `src/gate/index.ts`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- `unsettled`(결과 불명·미정산) 상태의 요청을 다시 보내도 되게 하는 우회(강제 옵션 등)를 만들지 마라. 이유: project1 에서 결과 불명 호출을 재전송해 한도를 낭비했다 (`docs/ADR.md` ADR-007).
- 관문에서 SQL 을 직접 쓰지 마라. `Store` 메서드만 쓴다. 이유: SQLite 입출력은 `src/store/` 에서만 한다 (AGENTS.md).
- `src/gate/` 에서 `node:fs` 를 import 하지 마라 (테스트 포함). 근거 폴더는 만들지 않는 경로로 넘긴다. 이유: ESLint 규칙이 막고, 관문은 파일을 다루지 않는다.
- 한도 구간을 UTC 나 실행 PC 시간대로 계산하지 마라. KST 고정이다. 이유: 결과가 실행 환경에 따라 달라지면 안 된다.
- 기존 테스트 파일을 고치지 마라.
