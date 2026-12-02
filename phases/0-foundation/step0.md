# Step 0: core-model

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙** (특히 `src/core/` 순수성)
- `/docs/pivot-model.md` — **엔티티 유형**, **층위**, **술어**, **근거 종류**, **정규화**, **이벤트와 감사 해시 체인** (`canonicalJson` 정의)
- `/docs/ARCHITECTURE.md` — **주입** (ID 접두사 표)

## 작업

`src/core/` 에 자료 모델 표·타입, 값 정규화, 해시 함수를 만든다. 모두 순수 함수다.

### `src/core/types.ts`

문서 표를 그대로 상수로 옮긴다. 순서도 문서 표 순서.

```ts
export const ENTITY_TYPES: readonly [...];           // pivot-model.md 엔티티 유형 표의 21개
export type EntityType = (typeof ENTITY_TYPES)[number];
export type Layer = 0 | 1 | 2 | 3 | 4 | 5;
export const LAYER_BY_TYPE: Readonly<Record<EntityType, Layer>>;
export const CONTROLS: readonly ['operator', 'third_party', 'unknown'];
export type Control = (typeof CONTROLS)[number];
export const SPECIFICITIES: readonly ['unique', 'narrow', 'broad', 'unknown'];
export type Specificity = (typeof SPECIFICITIES)[number];
export const PREDICATES: readonly [...];             // 술어 표의 14개
export type Predicate = (typeof PREDICATES)[number];
export const PREDICATE_RULES: Readonly<Record<Predicate, {
  subject: readonly EntityType[]; object: readonly EntityType[];
}>>;
export const ROLES: readonly ['registrant', 'admin', 'tech', 'billing'];
export type Role = (typeof ROLES)[number];
export const EVIDENCE_KINDS: readonly [...];         // 근거 종류 표의 6개
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];
export const ID_PREFIXES: readonly ['case', 'ev', 'en', 'as', 'lg', 'evt', 'run'];
export type IdPrefix = (typeof ID_PREFIXES)[number];
export type Now = () => Date;
export type NewId = (prefix: IdPrefix) => string;

export function isEntityType(x: string): x is EntityType;
export function isPredicate(x: string): x is Predicate;
export function isEvidenceKind(x: string): x is EvidenceKind;
export function isAllowedPredicate(p: Predicate, subjectType: EntityType, objectType: EntityType): boolean;
```

### `src/core/normalize.ts`

```ts
export type NormalizeResult = { ok: true; value: string } | { ok: false; error: string };
export function normalizeValue(type: EntityType, raw: string): NormalizeResult;
```

- `docs/pivot-model.md` **정규화** 표의 규칙을 유형마다 그대로 구현한다. 예외를 던지지 않는다 (`new URL` 예외도 잡아서 실패로).
- `error` 는 사람이 읽을 짧은 영어 문장이면 된다 (테스트는 `ok` 만 본다).
- 허용 import: `node:url` 의 `domainToASCII`, `node:net` 의 `isIP` 만.

### `src/core/hash.ts`

```ts
export function canonicalJson(value: unknown): string;
export function sha256Hex(input: string | Uint8Array): string;  // 문자열은 UTF-8 로
```

- `canonicalJson` 규칙은 `docs/pivot-model.md` **이벤트와 감사 해시 체인** 마지막 문단 그대로.
- 허용 import: `node:crypto` 의 `createHash` 만.

## 테스트

테스트를 먼저 쓴다. 파일: `src/core/types.test.ts`, `src/core/normalize.test.ts`, `src/core/hash.test.ts`.

- types
  - `ENTITY_TYPES` 길이 21, `PREDICATES` 길이 14, `EVIDENCE_KINDS` 길이 6.
  - `LAYER_BY_TYPE` 가 엔티티 유형 표의 layer 와 같다 (21개 전부 표로 단언).
  - `isAllowedPredicate`: 술어 표의 각 행에서 허용 조합 하나 이상 `true`, 표에 없는 조합 하나 이상 `false` (예: `lists_seller` 의 subject `url` → `false`, `embeds` 의 object `adsense_pub` subject `url` → `true`).
- normalize
  - `docs/pivot-model.md` **정규화** 절의 "정규화 예" 표의 모든 행을 그대로 테스트한다 (`cert_sha256` 행은 64자리 16진 문자열을 만들어 확인).
  - 유형마다 실패 사례 하나 이상 (예: `gtm_id` `"GTM-1"`, `telegram` `"@abc"`(5자 미만), `phone` `"12345"`, `discord_invite` `"a"`, `favicon_hash` `"xyz"`, `analytics_id` `"UA-1-1"`, `asn` `"AS4294967296"`, `email` `"@example.com"`, 텍스트 유형 빈 문자열과 201자).
  - 텍스트 유형: `"  Example   Holdings LLC "` 가 `hosting`·`registrar`·`person_name`·`org_name`·`privacy_customer`·`person` 모두에서 `example holdings llc`.
  - 어떤 입력에도 예외를 던지지 않는다: 유형 21개 × 입력 `["", " ", "%%%", "http://", "[::1]", "a".repeat(1000)]` 를 돌려 예외 없음.
- hash
  - `canonicalJson({ b: 1, a: [3, { d: 1, c: 2 }] })` === `'{"a":[3,{"c":2,"d":1}],"b":1}'`.
  - `canonicalJson({ a: undefined, b: null })` === `'{"b":null}'`.
  - `NaN`, `Infinity`, `1n`, 함수, `Symbol('x')`, 최상위 `undefined`, 배열 원소 `undefined`, `new Date(0)`, `new Uint8Array(1)`, `new Map()`, `{ a: new Date(0) }` 는 `TypeError`. `Object.create(null)` 에 키를 넣은 객체는 평범한 객체처럼 직렬화된다.
  - `sha256Hex('abc')` === `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`.
  - 같은 내용의 `string` 과 `Uint8Array` 입력이 같은 해시.

## 허용 경로

- `src/core/types.ts`
- `src/core/types.test.ts`
- `src/core/normalize.ts`
- `src/core/normalize.test.ts`
- `src/core/hash.ts`
- `src/core/hash.test.ts`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- `src/core/` 에서 `node:fs`, `node:sqlite`, `fetch`, `Date.now`, 인자 없는 `new Date()`, `Math.random`, `process` 를 쓰지 마라. 이유: core 는 같은 입력에 같은 결과를 내는 순수 로직이어야 평가·감사 체인을 재현할 수 있다.
- 정규화 규칙을 문서와 다르게 "개선"하지 마라 (예: `www.` 제거, 공개 접미사 목록 적용). 이유: 엔티티 키가 바뀌면 전역 그래프에서 같은 값이 둘로 갈라지거나 다른 값이 합쳐진다. 바꿀 필요가 보이면 요약에 적어라.
- 새 npm 패키지를 설치하지 마라. 이유: Codex 환경에 네트워크가 없고 의존성은 `docs/SETUP.md` 에 고정돼 있다.
- 테스트·주석에 실제 조사 값(실제 도메인·ID·이름)을 쓰지 마라. `*.example`, `pub-0000000000000001` 같은 가상 값만. 이유: 실제 값은 `eval/private/` 밖으로 나가면 안 된다.
