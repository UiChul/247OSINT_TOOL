# Step 1: core-verify

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙**
- `/docs/pivot-model.md` — **인용 검증**, **독립 그룹**, **근거 종류**
- 이전 step 산출물: `src/core/types.ts` (`EvidenceKind`)

## 작업

### `src/core/verify.ts`

```ts
export const MAX_QUOTE_LENGTH = 500;
export function normalizeForQuote(s: string): string;
export type VerifyFailCode =
  | 'empty_quote' | 'quote_too_long' | 'quote_not_in_evidence' | 'empty_value' | 'value_not_in_quote';
export type VerifyResult = { code: 'ok' } | { code: VerifyFailCode; index?: number };
export function verifyQuote(evidenceText: string, quote: string, raws: readonly string[]): VerifyResult;
```

- `normalizeForQuote` 는 문서의 코드 블록 그대로.
- `verifyQuote` 는 문서 표의 순서대로 검사하고 처음 걸린 실패를 돌려준다. `index` 는 `empty_value`, `value_not_in_quote` 에서만 넣는다.
- 입력 문자열·배열을 바꾸지 않는다.

### `src/core/independence.ts`

```ts
export interface EvidenceSource { kind: EvidenceKind; sourceUrl?: string | null; provider?: string | null }
export function independenceGroup(src: EvidenceSource): string;
```

- `docs/pivot-model.md` **독립 그룹** 표를 위에서부터 적용한다.
- 표가 요구하는 값이 없거나 형식이 틀리면(`web_page`·`archived_page` 에 `sourceUrl` 없음, `new URL` 실패, `api_response` 에 `provider` 없음) `TypeError` 를 던진다. 이 검사는 store 가 근거를 저장하기 전에 쓴다.

## 테스트

테스트를 먼저 쓴다. 파일: `src/core/verify.test.ts`, `src/core/independence.test.ts`.

- verify
  - `ok`: 원문 `"google.com, pub-0000000000000001, DIRECT"`, 인용 `"pub-0000000000000001, DIRECT"`, raws `["pub-0000000000000001"]`.
  - 공백 차이 무시: 원문에 `"a\n\n  b"`, 인용 `"a b"` → `ok`.
  - 대소문자 구분: 원문 `"Contact: Admin@Site.example"`, 인용 `"contact: admin@site.example"` → `quote_not_in_evidence`.
  - HTML 엔티티를 풀지 않음: 원문 `"a &amp; b"`, 인용 `"a & b"` → `quote_not_in_evidence`.
  - 표의 각 실패 코드를 하나씩: 공백만 있는 인용 → `empty_quote`; 501자 인용 → `quote_too_long`; 정확히 500자 인용이 원문에 있으면 `ok`; raws `["x", " "]` → `empty_value` + `index` 1; raws `["pub-0000000000000001", "pub-0000000000000002"]` 중 두 번째가 인용에 없으면 `value_not_in_quote` + `index` 1.
  - 순서: 인용이 원문에 없고 raw 도 비었으면 `quote_not_in_evidence` (3번이 4번보다 먼저).
  - NFC: 원문이 조합형(`"가"`), 인용이 완성형(`"가"`)이면 `ok`.
  - raws 가 빈 배열이면 인용만 검사한다.
- independence
  - 표의 각 행: `web_page` + `https://Site.example/a` → `web:site.example`; `manual_capture` 에 `sourceUrl` 없음 → `manual`; `archived_page` + `https://web.archive.org/web/20200101000000id_/http://site.example/ads.txt` → `web:site.example`; `archived_page` + `https://archive.example/x` → `archive:archive.example`; `archived_page` + `https://web.archive.org/web/2020/not-a-url` → `archive:web.archive.org`; `archived_page` + `https://web.archive.org/web/2020/http://` (해석 안 되는 URL) → `archive:web.archive.org`; `api_response` + provider `domaintools` → `api:domaintools`; `dns_answer` → `dns`; `ct_record` → `ct`.
  - `web_page` 에 `sourceUrl` 없음, `api_response` 에 `provider` 없음 → `TypeError`.

## 허용 경로

- `src/core/verify.ts`
- `src/core/verify.test.ts`
- `src/core/independence.ts`
- `src/core/independence.test.ts`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- 인용 비교를 대소문자 무시·엔티티 디코딩·유사도 비교로 느슨하게 하지 마라. 이유: 원문에 없는 인용으로 연결을 저장하지 않는 것이 이 시스템의 핵심 불변식이다 (AGENTS.md CRITICAL). 공백 차이만 허용한다.
- `src/core/` 순수성 규칙(AGENTS.md)을 어기지 마라. `URL` 전역 생성자는 써도 된다.
- 기존 테스트 파일(`src/core/*.test.ts`, `src/store/toolchain.test.ts`)을 고치지 마라. 이유: 기존 테스트는 앞 step 의 계약이고, 허용 경로에 이름이 없는 기존 테스트는 고치지 않는다 (AGENTS.md **Codex 작업 규칙**).
