# Step 2: store

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙** (SQLite·근거 파일 입출력은 `src/store/` 에서만, 시각·ID 주입)
- `/docs/pivot-model.md` — **근거 종류**, **인용 검증** (연결 저장 규칙 1~7), **독립 그룹**, **저장 스키마**, **이벤트와 감사 해시 체인**
- `/docs/gate.md` — **한도** (사용량 정의)
- `/docs/ARCHITECTURE.md` — **주입**
- 이전 step 산출물: `src/core/types.ts`, `src/core/normalize.ts`, `src/core/hash.ts`, `src/core/verify.ts`, `src/core/independence.ts`

## 작업

`node:sqlite` 의 `DatabaseSync` 와 근거 파일 저장으로 `Store` 를 구현한다.

### `src/store/types.ts`

```ts
export interface ValueRef { type: EntityType; raw: string }
export interface EntityRecord {
  id: string; type: EntityType; value: string; display: string; layer: Layer;
  control: Control; specificity: Specificity; firstSeenAt: string;
}
export interface EvidenceRecord {
  id: string; sha256: string; kind: EvidenceKind; sourceUrl: string | null; provider: string | null;
  subjectEntityId: string | null; fetchedAt: string; contentType: string | null; byteLength: number;
  independenceGroup: string; createdAt: string;
}
export interface AssertionRecord {
  id: string; subjectId: string; predicate: Predicate; objectId: string; evidenceId: string; quote: string;
  role: Role | null; validFrom: string | null; validTo: string | null; independenceGroup: string;
  createdBy: string; createdAt: string;
}
export interface CaseRecord { id: string; label: string; createdAt: string; seedEntityIds: string[] }
export type LedgerState = 'reserved' | 'settled' | 'released' | 'unknown';
export interface LedgerEntry {
  id: string; requestKey: string; provider: string; method: string; paramsJson: string; caseId: string | null;
  state: LedgerState; attempts: number; reservedUnits: number; actualUnits: number | null;
  reservedAt: string; settledAt: string | null; note: string | null;
}
export type EventType =
  | 'case_created' | 'evidence_added' | 'entity_added' | 'assertion_added' | 'assertion_rejected'
  | 'ledger_reserved' | 'ledger_settled' | 'ledger_released' | 'ledger_unknown' | 'gate_refused';
export interface EventRecord {
  seq: number; id: string; at: string; type: EventType; payload: Record<string, unknown>;
  prevHash: string; hash: string;
}
export interface PutEvidenceInput {
  kind: EvidenceKind; bytes: Uint8Array; fetchedAt: string;
  sourceUrl?: string; provider?: string; subject?: ValueRef; contentType?: string;
}
export interface AddAssertionInput {
  subject: ValueRef; predicate: Predicate; object: ValueRef; evidenceId: string; quote: string;
  role?: Role | null; validFrom?: string | null; validTo?: string | null; createdBy: string;
}
export type AssertionRejectReason =
  | 'evidence_not_found' | 'predicate_not_allowed' | 'invalid_role' | 'invalid_date'
  | 'subject_not_linked' | VerifyFailCode | 'invalid_value';
export type AddAssertionResult =
  | { ok: true; assertion: AssertionRecord }
  | { ok: false; reason: AssertionRejectReason };
export type NewLedgerRow = Omit<LedgerEntry, 'id'>;
export type LedgerPatch = Partial<Pick<LedgerEntry,
  'state' | 'attempts' | 'reservedUnits' | 'actualUnits' | 'reservedAt' | 'settledAt' | 'note'>>;

export interface Store {
  close(): void;
  createCase(label: string, seeds: readonly ValueRef[]): CaseRecord;
  getCase(id: string): CaseRecord | undefined;
  upsertEntity(ref: ValueRef): EntityRecord;
  getEntity(id: string): EntityRecord | undefined;
  findEntity(type: EntityType, normalizedValue: string): EntityRecord | undefined;
  putEvidence(input: PutEvidenceInput): EvidenceRecord;
  getEvidence(id: string): EvidenceRecord | undefined;
  readEvidenceBytes(id: string): Uint8Array;
  readEvidenceText(id: string): string;
  addAssertion(input: AddAssertionInput): AddAssertionResult;
  listAssertions(filter: { entityId?: string; evidenceId?: string }): AssertionRecord[];
  insertLedger(row: NewLedgerRow): LedgerEntry;
  updateLedger(id: string, patch: LedgerPatch): LedgerEntry;
  getLedger(id: string): LedgerEntry | undefined;
  getLedgerByKey(requestKey: string): LedgerEntry | undefined;
  sumLedgerUnits(provider: string, fromIso: string, toIso: string): number;
  appendEvent(type: EventType, payload: Record<string, unknown>): EventRecord;
  listEvents(): EventRecord[];
  verifyAuditChain(): { ok: true } | { ok: false; seq: number };
}
export class InvalidValueError extends Error {}
export class InvalidEvidenceError extends Error {}
export class EvidenceNotFoundError extends Error {}
export class LedgerNotFoundError extends Error {}
export class SchemaVersionError extends Error {}
```

### `src/store/schema.ts`

`docs/pivot-model.md` **저장 스키마** 의 SQL 을 그대로 문자열 상수로 둔다. `SCHEMA_VERSION = 1`.

### `src/store/evidence-files.ts`

```ts
export function evidenceFilePath(evidenceDir: string, sha256: string): string;          // join(evidenceDir, sha256.slice(0, 2), `${sha256}.bin`)
export function writeEvidenceFile(evidenceDir: string, sha256: string, bytes: Uint8Array): void;
export function readEvidenceFile(evidenceDir: string, sha256: string): Uint8Array;
```

- `sha256` 이 `/^[0-9a-f]{64}$/` 가 아니면 세 함수 모두 `TypeError` (경로 조작 방지).
- `writeEvidenceFile`: 하위 폴더를 만들고(`recursive`) 쓴다. 같은 경로에 파일이 이미 있으면 쓰지 않는다.
- `readEvidenceFile`: 파일이 없으면 `EvidenceNotFoundError`.
- `evidenceDir` 는 첫 근거 쓰기·읽기 전까지 만들지도 읽지도 않는다 (관문 테스트가 근거 없이 store 를 연다).

### `src/store/sqlite-store.ts`

```ts
export interface OpenStoreOptions { dbPath: string; evidenceDir: string; now: Now; newId: NewId }
export function openStore(opts: OpenStoreOptions): Store;
```

- 열 때: `PRAGMA foreign_keys = ON`. `dbPath` 가 `':memory:'` 가 아니면 `PRAGMA journal_mode = WAL`. 표가 없으면 스키마를 만들고 `meta` 에 `schema_version` = `1`. 있으면 값이 `1` 이 아닐 때 연결을 닫은 뒤 `SchemaVersionError` (Windows 에서 열린 파일은 지울 수 없다).
- 모든 공개 쓰기 메서드는 `BEGIN` … `COMMIT` 트랜잭션 하나 안에서 행과 이벤트를 함께 쓴다. 예외면 `ROLLBACK` 후 다시 던진다. 트랜잭션은 공개 메서드만 연다. 메서드끼리 공유하는 처리(엔티티 upsert, 이벤트 추가)는 트랜잭션을 열지 않는 내부 함수로 두고, 공개 메서드가 다른 공개 쓰기 메서드를 부르지 않는다 (SQLite 는 중첩 `BEGIN` 에서 예외를 던진다).
- 이벤트·해시: `docs/pivot-model.md` **이벤트와 감사 해시 체인** 표와 공식 그대로. 이벤트 `id` = `newId('evt')`, `at` = `now().toISOString()`.
- `createCase`: seed 마다 `upsertEntity` 와 같은 처리, 정규화 실패면 `InvalidValueError` (아무것도 쓰지 않음). 정규화 후 같은 엔티티가 된 seed 는 처음 것만 남긴다 (`seedEntityIds` 는 중복 없이 seed 순서). ID `newId('case')`.
- `upsertEntity`: `normalizeValue` 실패면 `InvalidValueError`. `(type, value)` 가 있으면 기존 행을 그대로 돌려준다. 새 행은 `newId('en')`, `display` = `raw.trim()`, `layer` = `LAYER_BY_TYPE[type]`, `control` = `unknown`, `specificity` = `unknown`.
- `putEvidence`: `docs/pivot-model.md` **근거 종류** 표의 필수·없음 조건을 검사하고(어기면 `InvalidEvidenceError`), `independenceGroup` 으로 그룹을 계산하고(`TypeError` 면 `InvalidEvidenceError`), `subject` 가 있으면 엔티티를 upsert 해 `subject_entity_id` 로 둔다. `fetchedAt` 은 `new Date(fetchedAt).toISOString() === fetchedAt` 인 UTC ISO 문자열만 받는다 (`Date.parse` 가 `NaN` 이거나 모양이 다르면 `InvalidEvidenceError`, 예: `2026-01-01`, `2026-01-01T00:00:00Z`). ID `newId('ev')`.
- `readEvidenceBytes`/`readEvidenceText`: 없는 ID 면 `EvidenceNotFoundError`. 텍스트는 `new TextDecoder('utf-8', { fatal: false })`.
- `addAssertion`: `docs/pivot-model.md` **인용 검증** 의 "연결 저장 규칙" 1~7 을 그 순서대로 검사한다. 그 앞의 `createdBy` 검사(`TypeError`, 아무것도 쓰지 않음)도 문서대로.
  - 거절이면 `assertion_rejected` 이벤트 하나만 남기고 `{ ok: false, reason }`. 통과면 엔티티 upsert(새 엔티티마다 `entity_added`) 후 `assertion_added`. ID `newId('as')`, `independence_group` 은 근거 행의 값, `role` 기본값 `null`.
- `listAssertions`: `entityId` 는 subject 또는 object 가 그 엔티티인 행. 정렬 `created_at`, `id` 오름차순.
- 장부: `insertLedger` 는 `newId('lg')` 로 행을 만들고 `ledger_reserved` 이벤트. `updateLedger` 는 행이 없으면 `LedgerNotFoundError`, 바뀐 뒤 `state` 에 맞는 이벤트를 남긴다 (pivot-model.md 표 아래 문단). 상태 전이 규칙은 검사하지 않는다 (관문 몫).
- `sumLedgerUnits`: `docs/gate.md` **한도** 의 사용량 정의 그대로 (`reserved_at` 이 `[fromIso, toIso)`).
- `verifyAuditChain`: `docs/pivot-model.md` **이벤트와 감사 해시 체인** 의 규칙 그대로 (`prev_hash` 가 앞 행 `hash` 와 같은지, `hash` 재계산이 같은지).

### `src/store/index.ts`

`openStore` 와 `types.ts` 의 공개 타입·오류를 다시 내보낸다.

## 테스트

테스트를 먼저 쓴다. 파일: `src/store/sqlite-store.test.ts`, `src/store/evidence-files.test.ts`. 근거 폴더는 `fs.mkdtempSync(join(os.tmpdir(), 'osint-store-'))` 로 만들고 `afterEach` 에서 지운다. 지우기 전에 테스트가 연 모든 `Store` 와 `DatabaseSync` 를 닫는다 (Windows 에서 열린 DB 파일은 지울 수 없어 `EBUSY`). `now` 는 호출마다 1초씩 증가하는 가짜, `newId` 는 `${prefix}_${n}` 가짜.

- 스키마: 새로 연 DB 의 `meta.schema_version` = `1`; 파일 DB 를 닫았다 다시 열어도 자료 유지; `schema_version` 을 `2` 로 바꾼 파일을 열면 `SchemaVersionError` 이고 그 뒤 DB 파일을 지울 수 있다 (연결이 닫혔다).
- 엔티티: `upsertEntity({ type: 'domain', raw: ' Site.EXAMPLE ' })` 두 번 → 같은 `id`, `value` `site.example`, `display` `Site.EXAMPLE`, `layer` 0, `entity_added` 이벤트 1개. 정규화 실패 → `InvalidValueError`, 행·이벤트 없음.
- 근거: 같은 바이트 두 번 저장 → 행 2개, 파일 1개(`<dir>/<앞2>/<sha>.bin`); `readEvidenceText` 가 원문과 같음; 잘못된 UTF-8 바이트도 예외 없이 디코딩; `web_page` 에 `sourceUrl` 없음, `dns_answer` 에 `provider` 있음, `api_response` 에 `provider` 없음, `fetchedAt` `"x"` → `InvalidEvidenceError`; `subject` 를 주면 엔티티가 생기고 `subjectEntityId` 가 그 id.
- `evidenceDir` 지연 생성: 존재하지 않는 경로로 열고 엔티티만 쓰면 폴더가 생기지 않는다.
- `fetchedAt` `2026-01-01` 과 `2026-01-01T00:00:00Z` → `InvalidEvidenceError`; `2026-01-01T00:00:00.000Z` → 저장.
- `createCase('x', [domain 'A.example', domain 'a.example'])` → `seedEntityIds` 1개.
- `evidence-files.test.ts`: 경로 모양 (`evidenceFilePath(dir, 'ab' + 'c'.repeat(62))` = `join(dir, 'ab', 'ab' + 'c'.repeat(62) + '.bin')`); 쓰기 후 읽기 같은 바이트; 같은 sha256 으로 다른 바이트를 다시 쓰면 처음 바이트가 남는다; 없는 파일 읽기 → `EvidenceNotFoundError`; `sha256` 이 `../x` 나 대문자 16진이면 `TypeError`.
- 연결 저장 (가상 값만):
  - 근거 `api_response`(provider `fixture`) 원문 `"Registrant Email: owner@site.example\nRegistrant Name: Example Owner"`, subject `domain` `site.example` 를 근거 subject 로 저장 → `addAssertion({ subject: domain site.example, predicate: 'registrant', object: email owner@site.example, quote: 'Registrant Email: owner@site.example', role: 'registrant', createdBy: 'code' })` → `ok`, 엔티티 2개(도메인은 이미 있음 → 새 것은 이메일 1개), `independenceGroup` `api:fixture`.
  - 연결 저장 규칙의 실패 사유마다 한 개씩: `evidence_not_found`, `predicate_not_allowed`(`lists_seller` 에 subject `url`), `invalid_role`(`embeds` 에 role `admin`; `registrant` 에 role `null`), `invalid_date`(`validFrom` `2026-02-30`; `validFrom` > `validTo`), `quote_not_in_evidence`, `value_not_in_quote`, `invalid_value`(object `email` raw 가 인용에는 있지만 `@` 둘), `subject_not_linked`(인용에 없고 근거 subject 와도 다른 도메인).
  - 거절마다 `assertion_rejected` 이벤트의 `payload.reason` 이 사유와 같고, `assertions` 행·새 엔티티가 생기지 않는다.
  - `createdBy` `'bot'` → `TypeError`, 이벤트도 생기지 않는다. `'llm:local-default'` 는 통과.
- `listAssertions({ entityId })` 가 subject·object 양쪽으로 찾는다.
- 장부: `insertLedger` → `ledger_reserved`; `updateLedger(id, { state: 'settled', actualUnits: 12, settledAt })` (reserved 10) → `ledger_settled` 의 `payload.overrun` `true`; `released`, `unknown` 이벤트; 없는 id → `LedgerNotFoundError`; `sumLedgerUnits` 가 상태별 단위 규칙과 `[from, to)` 경계를 지킨다 (경계 시각과 같은 `reserved_at` 은 `from` 이면 포함, `to` 면 제외).
- 감사 체인: 여러 쓰기 후 `verifyAuditChain()` → `{ ok: true }`; 첫 이벤트 `prevHash` 는 `"0".repeat(64)`; 파일 DB 를 다른 `DatabaseSync` 연결로 열어 3번째 이벤트의 `payload_json` 을 바꾸면 `{ ok: false, seq: 3 }`. 새 DB 에서 2번째 이벤트 행을 지우면 `{ ok: false, seq: 3 }` (3번째 행의 `prev_hash` 가 1번째 행 `hash` 와 다르다).
- 트랜잭션: `createCase` 의 seed 중 하나가 정규화 실패면 사건·엔티티·이벤트가 하나도 남지 않는다.

## 허용 경로

- `src/store/types.ts`
- `src/store/schema.ts`
- `src/store/evidence-files.ts`
- `src/store/evidence-files.test.ts`
- `src/store/sqlite-store.ts`
- `src/store/sqlite-store.test.ts`
- `src/store/index.ts`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- 인용 검증을 통과하지 않은 연결을 저장하는 경로(옵션, 강제 플래그 등)를 만들지 마라. 이유: AGENTS.md CRITICAL — 원문에 없는 인용으로 연결을 저장하지 않는다.
- 이벤트 행을 고치거나 지우는 메서드를 만들지 마라. 이유: 감사 로그는 append-only 해시 체인이다.
- `Date.now()`, 인자 없는 `new Date()`, `crypto.randomUUID()` 를 store 안에서 쓰지 마라. 주입된 `now`·`newId` 만 쓴다. 이유: 같은 입력 + 같은 주입값 = 같은 결과.
- 근거 바이트를 변환(정규화·디코딩 후 재인코딩)해서 저장하지 마라. 이유: 원문 바이트와 sha256 이 근거의 정체성이다.
- 기존 테스트(`src/core/*.test.ts`, `src/store/toolchain.test.ts`)를 고치지 마라.
