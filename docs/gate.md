# 관문 (gate)

유료·원격 호출이 지나가는 유일한 입구. project1 에서 같은 조회를 반복해 과금된 일(DomainTools 147회, Iris 10회 낭비)과 결과가 불분명한 호출을 다시 보낸 일을 막는다.

phase 0 구현 범위: **요청 키**, **장부 상태**, **한도**, **판정 순서**, **API**. **과금 규칙**과 **범위 검사**는 phase 2 다.

## 요청 키

```ts
requestKey({ provider, method, params, caseId }) =
  sha256Hex(canonicalJson({ provider, method, params, caseId: caseId ?? null }))
```

- `canonicalJson`, `sha256Hex` 는 `src/core/hash.ts` (`docs/pivot-model.md` **이벤트와 감사 해시 체인**).
- 인자 객체의 키 순서가 달라도 같은 키다. 값이 하나라도 다르면 다른 키다.
- `requestKey` 는 순수 함수이므로 `src/core/` 에 둔다 (`src/core/request-key.ts`).

## 장부 상태

단위(units)는 공급자가 과금하는 단위의 정수다 (예: DomainTools WHOIS History 는 기록 건수). 0 이상 정수가 아니면 `RangeError`.

| 현재 상태 | 동작 | 다음 상태 | 비고 |
|---|---|---|---|
| (없음) | `reserve` | `reserved` | `attempts` = 1 |
| `released` | `reserve` (같은 키) | `reserved` | `attempts` + 1, `reserved_units`·`reserved_at` 새 값, `actual_units`·`settled_at`·`note` 는 `null` |
| `reserved` | `settle(actual)` | `settled` | `overrun` = `actual > reserved_units` |
| `unknown` | `settle(actual)` | `settled` | 사람이 공급자 사용량과 대조한 뒤 |
| `reserved` | `release` | `released` | 호출이 공급자에 닿지 않았거나 미과금이 확인됨 |
| `unknown` | `release` | `released` | 사람이 미과금을 확인한 뒤 |
| `reserved` | `markUnknown(note)` | `unknown` | 시간 초과 등 결과 불명 |
| 그 밖 | — | — | `InvalidTransitionError` 를 던진다 |

`settled`, `reserved`, `unknown` 상태의 키로 다시 `reserve` 하면 상태는 바뀌지 않고 아래 **판정 순서**의 결정이 나온다.

## 한도

```ts
type GateLimits = Readonly<Record<string, { daily: number; monthly: number }>>;
```

- 구간은 **KST(UTC+9) 기준** 달력 하루·달력 한 달이다. `src/core/window.ts` 의 `kstDayRange(now)`, `kstMonthRange(now)` 가 `{ fromIso, toIso }` (UTC ISO, `[from, to)`) 를 돌려준다.
  - 예: `now` = `2026-12-01T15:00:00.000Z` (KST 12월 2일 00:00) → 하루 `2026-12-01T15:00:00.000Z` ~ `2026-12-02T15:00:00.000Z`, 한 달 `2026-11-30T15:00:00.000Z` ~ `2026-12-31T15:00:00.000Z`.
  - 예: `now` = `2026-12-01T14:59:59.999Z` (KST 11월 30일 23:59:59.999) → 하루 `2026-11-29T15:00:00.000Z` ~ `2026-11-30T15:00:00.000Z`, 한 달 `2026-10-31T15:00:00.000Z` ~ `2026-11-30T15:00:00.000Z`.
- 사용량 = 그 공급자의 장부 행 중 `reserved_at` 이 구간 안인 행의 합. 행마다 `reserved`·`unknown` 은 `reserved_units`, `settled` 는 `actual_units`, `released` 는 0.

## 판정 순서

`reserve(req)` 는 위에서부터 먼저 맞는 하나를 돌려준다. `reserved` 가 아닌 결정은 `gate_refused` 이벤트를 남긴다.

| 순서 | 조건 | `decision` |
|---|---|---|
| 1 | `limits` 에 `provider` 가 없음 | `unknown_provider` |
| 2 | 같은 요청 키 행이 `settled` | `duplicate` (`ledgerId` 포함. 다시 부르지 말고 저장된 근거를 쓴다) |
| 3 | 같은 요청 키 행이 `reserved` 또는 `unknown` | `unsettled` (`ledgerId` 포함. 정산 전에는 다시 보내지 않는다) |
| 4 | 하루 사용량 + `worstCaseUnits` > `daily` | `over_daily_limit` |
| 5 | 한 달 사용량 + `worstCaseUnits` > `monthly` | `over_monthly_limit` |
| 6 | 그 밖 | `reserved` (`ledgerId`, `requestKey` 포함) |

## API

```ts
interface ReserveRequest {
  provider: string;
  method: string;
  params: Record<string, unknown>;
  caseId?: string;
  worstCaseUnits: number;
}
type ReserveDecision =
  | 'reserved' | 'duplicate' | 'unsettled'
  | 'unknown_provider' | 'over_daily_limit' | 'over_monthly_limit';
interface ReserveResult { decision: ReserveDecision; requestKey: string; ledgerId?: string }

interface Gate {
  reserve(req: ReserveRequest): ReserveResult;
  settle(ledgerId: string, actualUnits: number): LedgerEntry & { overrun: boolean };
  release(ledgerId: string): LedgerEntry;
  markUnknown(ledgerId: string, note: string): LedgerEntry;
  usage(provider: string): { daily: number; monthly: number };
}
function createGate(deps: { store: Store; now: () => Date; limits: GateLimits }): Gate;
```

`LedgerEntry` 는 `src/store/` 가 정의한 장부 행 타입이다. 없는 `ledgerId` 는 `LedgerNotFoundError`.

## 과금 규칙 (phase 2)

공급자·방법마다 "최악 소비 단위"를 계산하는 규칙을 둔다. 예: DomainTools WHOIS History 는 먼저 기록 건수만 확인하고, `limit` 만큼을 최악 소비로 예약한다. 규칙과 월 한도 수치는 계약 조건을 확인한 뒤 phase 2 에서 표로 정한다.

## 범위 검사 (phase 2)

- 사건 범위 밖 대상, PRD **제외** 목록(로그인 우회, CAPTCHA 자동 해제, 사칭 접촉 등)에 해당하는 방법은 관문이 거절한다.
- 로그인 서비스 유형 A~E 의 처리 방식은 `docs/integrations.md` **로그인 서비스**.
