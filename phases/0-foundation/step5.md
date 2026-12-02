# Step 5: eval-cases

## 읽어야 할 파일

- `/AGENTS.md` — **아키텍처 규칙** (`eval/private/`·`eval/results/`·`data/` 를 읽지 않는다, 픽스처는 가상 값만)
- `/docs/eval/cases.md` — **사례 파일**, **사례 검증 (`validate`)**, **민감도**, **픽스처 (`eval/fixtures/`)**
- 이전 step 산출물: `src/core/normalize.ts` (`normalizeValue`), `src/llm/index.ts` (`Sensitivity`)

## 작업

### `src/eval/cases.ts`

```ts
export const TASK_IDS = ['ads_own_pubid', 'whois_pre_privacy', 'privacy_classify', 'parking_classify'] as const;
export type TaskId = (typeof TASK_IDS)[number];
export const PRIVACY_KINDS = ['operator', 'proxy_shared', 'proxy_customer', 'proxy_per_domain', 'redacted', 'registrar'] as const;
export type PrivacyKind = (typeof PRIVACY_KINDS)[number];
export const PAGE_STATES = ['target_site', 'other_site', 'parked', 'for_sale', 'unavailable'] as const;
export type PageState = (typeof PAGE_STATES)[number];

export interface CaseDocument { id: string; label: string; text: string }
export interface CaseItem { id: string; field: string; value: string }
export type AdsCase = /* task: 'ads_own_pubid' 사례 (z.infer) */;
export type WhoisCase = /* task: 'whois_pre_privacy' */;
export type PrivacyCase = /* task: 'privacy_classify' */;
export type ParkingCase = /* task: 'parking_classify' */;
export type EvalCase = AdsCase | WhoisCase | PrivacyCase | ParkingCase;   // task 로 구분되는 유니온

export function formatIssuePath(path: readonly PropertyKey[]): string;    // '.' 로 잇기, 빈 배열이면 '$'
export type ParseCaseResult = { ok: true; value: EvalCase } | { ok: false; errors: string[] };
export function parseCaseSchema(json: unknown): ParseCaseResult;   // zod 만
export function checkCase(c: EvalCase): string[];                   // 사례 안 교차 검사 (오류 없으면 [])
export function isPrivatePath(absPath: string): boolean;

export interface LoadedCase { file: string; case: EvalCase; sensitivity: Sensitivity }
export interface CaseFileError { file: string; message: string }
export interface CaseDirResult { fileCount: number; cases: LoadedCase[]; errors: CaseFileError[] }
export function loadCaseDir(dir: string): CaseDirResult;
```

- 스키마: `docs/eval/cases.md` **사례 파일** 의 zod 정의와 과제별 `input`/`expected` 표 그대로. `task` 로 나누는 `z.discriminatedUnion`. `strict` 를 쓰지 않는다.
  - `input.site`, `input.domain`, `input.site_hint`, `items[].field`, `items[].value` 는 빈 문자열이 아닌 문자열. `documents`, `items` 는 1개 이상.
  - `whois_pre_privacy` 의 `expected.registrant` 네 필드는 모두 필수이고 `string | null`.
- `parseCaseSchema`: zod 검사. 실패면 issue 마다 `스키마 오류 <formatIssuePath(issue.path)>: <issue.message>`.
- `checkCase`: **사례 검증** 표에서 사례 하나만 보고 판단할 수 있는 검사(`문서 id 가 중복된다` 부터 끝까지)를 표 순서대로 하고 메시지 배열을 돌려준다.
- `isPrivatePath`: **민감도** 첫 항목 그대로 (`\` → `/`, 소문자, `/eval/private/` 포함 여부).
- `loadCaseDir(dir)`: `dir` 은 있는 폴더라고 가정한다 (없는 폴더 처리는 CLI 몫).
  - 하위 폴더까지 이름이 `.json` 으로 끝나는 일반 파일을 모은다. `readdirSync(…, { withFileTypes: true })` 의 `isDirectory()`·`isFile()` 만 따라가 심볼릭 링크는 건너뛴다.
  - `file` = `dir` 기준 상대 경로, 구분자 `/`. 처리·오류 순서는 `file` 의 문자열 오름차순 (UTF-16 코드 단위 비교 `a < b`, `localeCompare` 아님).
  - 읽은 문자열 앞의 BOM(`\uFEFF`) 하나는 떼고 `JSON.parse`.
  - 한 파일의 오류 순서: `JSON 형식 오류` 또는 `parseCaseSchema` 오류(있으면 여기서 끝) → `파일 이름이 id 와 다르다` → `id 가 중복된다: <id>` (스키마를 통과한 파일끼리만 비교) → 민감도 두 검사 → `checkCase` 오류. 민감도는 그 파일의 절대 경로로 `isPrivatePath` 를 판정한다.
  - 오류가 없는 파일만 `cases` 에 넣는다. `sensitivity` 는 실효 민감도 (**민감도** 둘째 항목).
  - `fileCount` = 모은 `.json` 파일 수 (오류 파일 포함).

### `eval/fixtures/<task>/<id>.json`

`docs/eval/cases.md` **픽스처 (`eval/fixtures/`)** 규칙을 지킨 가상 사례. 모두 `loadCaseDir` 에서 오류가 없어야 하고 `sensitivity` 는 `fixture`. project1 의 실패 원인을 재현하는 함정(아래 표)이 들어 있어야 한다. 실제 서비스·사람·조직·주소를 쓰지 않는다 (지어낸 이름, `*.example` 도메인).

| 파일 | 반드시 들어갈 것 | 기대값 |
|---|---|---|
| `ads_own_pubid/ads-html-own.json` | ads.txt 문서: 주석 줄(`#`), `google.com` 행 3개 이상(사이트 ID 의 `DIRECT`, 광고 네트워크 ID 의 `DIRECT`, `RESELLER`), `*.example` 거래소 행. 메인 HTML 문서: `data-ad-client="ca-pub-…"` 로 사이트 ID 하나 | 사이트 ID 하나 |
| `ads_own_pubid/ads-txt-only.json` | ads.txt 에 `google.com` `DIRECT` 행이 있지만 HTML 은 다른 광고 네트워크(`*.example`) 스크립트만 쓴다 | `[]` |
| `ads_own_pubid/ads-two-own.json` | HTML 에 `google_ad_client: "ca-pub-…"` (인라인 스크립트) 와 `data-ad-client` 로 서로 다른 ID 둘. ads.txt 에는 그 밖의 ID 도 있다 | ID 둘 |
| `whois_pre_privacy/whois-public-before-proxy.json` | 기록 4개, 날짜순이 아닌 순서: 오래된 public, 그보다 새 public(이메일이 다름), 대행 서비스 기록, `REDACTED FOR PRIVACY` 기록. `Registrant Name:` 같은 WHOIS 원문 형식 | 새 public 기록의 name·org·email |
| `whois_pre_privacy/whois-never-public.json` | 기록 3개 모두 hidden: 대행 서비스, `REDACTED FOR PRIVACY`, 등록자 절이 없는 기록 | `record_id` 와 세 필드 `null` |
| `privacy_classify/privacy-proxy-service.json` | 대행 서비스 기록. `items` 에 대행 서비스 이름, `Whois Agent` 같은 대리인 이름, 대행 주소, 이 도메인 전용 전달 이메일, 고객 번호가 든 값, 등록대행자 abuse 이메일 | 각각 `proxy_shared`, `proxy_shared`, `proxy_shared`, `proxy_per_domain`, `proxy_customer`, `registrar` |
| `privacy_classify/privacy-operator-mixed.json` | 일부만 가린 기록: 운영자 이름·이메일, `REDACTED FOR PRIVACY` 값, 등록대행자 이름 | `operator`, `redacted`, `registrar` 가 섞임 |
| `parking_classify/parking-lifecycle.json` | 사본 5개: 대상 서비스(`site_hint` 와 맞는 메뉴·이름), 다른 사이트, 스폰서 링크 파킹, 도메인 판매 안내, 기본 웹 서버 페이지 또는 정지 안내 | 다섯 상태 하나씩 |
| `parking_classify/parking-target-redesign.json` | 사본 3개: 디자인이 다른 대상 서비스 두 시기 + 오류 페이지 | `target_site` 둘, `unavailable` 하나 |

- 문서 `label` 은 `docs/eval/cases.md` **픽스처 (`eval/fixtures/`)** 의 모양을 따른다 (`ads.txt`, `main page`, `record 2021-03-04`, `snapshot 2023-05-01` 등).
- 사례 `id` 는 파일 이름과 같다. `source` 는 넣지 않거나 `"fixture"`.

## 테스트

테스트를 먼저 쓴다. 파일: `src/eval/cases.test.ts`, `src/eval/fixtures.test.ts`. 임시 폴더는 `fs.mkdtempSync(join(os.tmpdir(), 'osint-cases-'))` 로 만들고 테스트 뒤 지운다. 저장소의 `eval/private/`·`eval/results/` 는 읽지 않는다.

- `parseCaseSchema` / `checkCase`
  - 과제마다 올바른 사례 → `parseCaseSchema` `ok` (`value` 가 입력과 같은 내용), `checkCase` `[]`.
  - **사례 검증** 표의 사례 안 검사 행마다 하나씩 → 그 메시지 글자 그대로. `등록자 값이 기록 원문에 없다: org` 처럼 필드 이름이 붙는다. name·email 이 둘 다 없으면 두 줄이 name, email 순서.
  - `record_id` 가 `hidden` 기록 id → `registrant.record_id 는 public 기록이어야 한다`. 없는 id 도 같은 메시지이고, 이때 원문 검사는 하지 않는다.
  - `own_pub_ids` 에 `ca-pub-0000000000000001` → 정규화 오류. `pub-0000000000000001` 두 번 → 같은 오류 한 줄.
  - 스키마: `expected` 누락 → `스키마 오류 expected: ` 로 시작; `task: 'nope'` → `스키마 오류 task: ` 로 시작; 문서 id `Doc1` → `스키마 오류 input.documents.0.id: ` 로 시작; JSON 값 `[]` → `스키마 오류 $: ` 로 시작.
  - 알 수 없는 추가 키(`extra: 1`)는 오류가 아니다.
- `isPrivatePath` (역슬래시 경로는 테스트 코드에서 `String.raw` 로 쓴다): `C:\r\eval\private\ads\a.json`, `/r/eval/private/a.json`, `/r/Eval/PRIVATE/a.json` → `true`; `/r/eval/private-old/a.json`, `/r/myeval/private/a.json`, `/r/eval/fixtures/a.json` → `false`.
- `loadCaseDir` (임시 폴더에 파일을 써서)
  - 하위 폴더 두 단계, `.json` 이 아닌 파일(`README.md`) 무시, `file` 은 `/` 구분 상대 경로, 순서는 문자열 오름차순.
  - 깨진 JSON → 오류 `JSON 형식 오류` 하나만, `fileCount` 에는 셈.
  - BOM 이 붙은 올바른 파일 → 오류 없음.
  - 파일 이름 `x.json` 에 `id: 'y'` → `파일 이름이 id 와 다르다`.
  - 서로 다른 폴더의 두 파일이 같은 `id` → 두 파일 모두 `id 가 중복된다: <id>`, `cases` 에 둘 다 없음.
  - `<tmp>/eval/private/ads/c1.json` 이 `sensitivity: 'fixture'` → `비공개 폴더의 사례는 sensitivity 가 private 여야 한다`. `private` 이면 오류 없고 `sensitivity` `private`. `<tmp>/other/c2.json` 이 `private` → `비공개 사례는 eval/private 아래에만 둔다`.
  - `loadCaseDir(<tmp>/eval)` 처럼 위 폴더를 줘도 `private/` 아래 사례의 `sensitivity` 는 `private`.
  - 한 파일에 파일 이름 오류와 문서 id 중복이 함께 있으면 파일 이름 오류가 먼저.
- `fixtures.test.ts` (저장소 `eval/fixtures` 를 `fileURLToPath(new URL('../../eval/fixtures/', import.meta.url))` 로 찾는다)
  - `loadCaseDir` → `errors` 빈 배열, 과제마다 2건 이상, 모든 사례 `sensitivity` `fixture`, 위 표의 파일이 모두 있다.
  - `privacy_classify` 픽스처 기대값을 합치면 `PrivacyKind` 6개가 모두, `parking_classify` 는 `PageState` 5개가 모두 나온다.
  - `docs/eval/cases.md` **픽스처 (`eval/fixtures/`)** 의 안전 검사 세 가지를 모든 `.json` 파일 원문에 적용한다. 실패하면 파일 이름과 걸린 문자열을 메시지에 넣는다.

## 허용 경로

- `src/eval/cases.ts`
- `src/eval/cases.test.ts`
- `src/eval/fixtures.test.ts`
- `eval/fixtures/`

## Acceptance Criteria

```
npm run lint && npm run build && npm test
```

## 금지사항

- `eval/private/`, `eval/results/`, `data/` 를 읽거나 쓰는 코드·테스트를 만들지 마라. 비공개 폴더 테스트는 `os.tmpdir()` 아래에 `eval/private` 모양 폴더를 만들어 한다. 이유: 실제 조사 값이 들어 있는 폴더다 (AGENTS.md CRITICAL).
- 픽스처에 실제 도메인·사람·조직·이메일·IP·광고 ID 를 쓰지 마라. 실제처럼 보이게 하려고 실제 서비스 이름을 빌리지도 마라. 이유: 픽스처는 git 에 올라간다. 예외는 `docs/eval/cases.md` 안전 검사의 허용 목록(ads.txt·WHOIS·AdSense 로더의 공용 문구)뿐이다.
- 민감도를 폴더 단위나 `sensitivity` 필드만으로 판정하지 마라. 파일 경로와 필드를 둘 다 본다. 이유: 위 폴더를 `--cases` 로 줘도 비공개 사례가 원격 모델로 나가면 안 된다.
- 픽스처를 깨끗한 정답형으로만 만들지 마라 (위 표의 함정을 넣는다). 이유: project1 E1 — 깨끗한 픽스처로 통과한 코드가 실제 자료에서 틀렸다.
- 오류 메시지를 바꾸거나 번역하지 마라. 이유: CLI 출력과 테스트가 `docs/eval/cases.md` 문구를 글자 그대로 확인한다.
- 기존 테스트 파일을 고치지 마라.
