# 평가 사례 파일

과제 목록·목적·실제 사례 준비는 `docs/eval.md`, 프롬프트·채점은 `docs/eval/tasks.md`, 실행·보고서는 `docs/eval/run.md`.

## 사례 파일

한 파일에 사례 하나. 파일 이름은 `<id>.json`. 폴더 아래 모든 `*.json` 을 하위 폴더까지 읽는다 (권장 배치: `<폴더>/<task>/<id>.json`). 심볼릭 링크는 파일·폴더 모두 따라가지 않고 건너뛴다. 파일 순서는 폴더 기준 상대 경로(`/` 구분자)의 문자열 오름차순이다. 이 문서의 "문자열 오름차순" 은 모두 UTF-16 코드 단위 비교(`a < b`)다. `localeCompare` 를 쓰지 않는다.

```ts
const Document = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
  label: z.string().min(1).max(200),
  text: z.string().min(1),
});
const CaseBase = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  task: z.enum(['ads_own_pubid', 'whois_pre_privacy', 'privacy_classify', 'parking_classify']),
  sensitivity: z.enum(['fixture', 'private']),
  source: z.string().optional(),   // 출처 메모 (예: project1 근거 ID). 사람용
  notes: z.string().optional(),
  input: /* 과제별 */,
  expected: /* 과제별 */,
});
```

과제별 `input` / `expected`:

| task | input | expected |
|---|---|---|
| `ads_own_pubid` | `{ site: string, documents: Document[] (1개 이상) }` | `{ own_pub_ids: string[] }` (정규화된 `pub-` 16자리, 중복 없음, 0개 가능) |
| `whois_pre_privacy` | `{ domain: string, documents: Document[] (1개 이상, 문서 하나 = 기록 하나, label 에 기록 날짜) }` | `{ records: { id: string, privacy: 'public' \| 'hidden' }[], registrant: { record_id: string \| null, name: string \| null, org: string \| null, email: string \| null } }` |
| `privacy_classify` | `{ domain: string, documents: Document[] (1개 이상), items: { id: string, field: string, value: string }[] (1개 이상) }` | `{ items: { id: string, kind: PrivacyKind }[] }` |
| `parking_classify` | `{ domain: string, site_hint: string, documents: Document[] (1개 이상, 문서 하나 = 사본 하나, label 에 날짜) }` | `{ documents: { id: string, state: PageState }[] }` |

- `PrivacyKind` = `operator` \| `proxy_shared` \| `proxy_customer` \| `proxy_per_domain` \| `redacted` \| `registrar`
- `PageState` = `target_site` \| `other_site` \| `parked` \| `for_sale` \| `unavailable`
- `items[].id` 는 `/^[a-z][a-z0-9_-]{0,31}$/`.

### 사례 검증 (`validate`)

한 파일에서 나온 오류는 모두 보고한다 (아래 표 순서, 한 검사는 한 파일에 한 번. 단 `스키마 오류` 는 issue 마다, `등록자 값이 기록 원문에 없다` 는 name·org·email 순서로 필드마다). 오류가 하나라도 있는 파일의 사례는 실행하지 않는다. zod issue 의 path 는 `.` 로 잇고, 비었으면 `$` 로 쓴다.

| 검사 | 오류 메시지 |
|---|---|
| `JSON.parse` 예외 | `JSON 형식 오류` (이 파일의 다른 검사는 하지 않는다) |
| zod 스키마 불일치 | issue 마다 `스키마 오류 <path>: <issue.message>` (이 파일의 아래 검사는 하지 않는다) |
| 파일 이름이 `<id>.json` 이 아님 | `파일 이름이 id 와 다르다` |
| 스키마를 통과한 파일 중 같은 `id` 가 둘 이상 (그 id 를 가진 파일 모두에) | `id 가 중복된다: <id>` |
| 비공개 파일(아래 **민감도**)인데 `sensitivity` 가 `private` 가 아님 | `비공개 폴더의 사례는 sensitivity 가 private 여야 한다` |
| 비공개 파일이 아닌데 `sensitivity` 가 `private` | `비공개 사례는 eval/private 아래에만 둔다` |
| 문서 `id` 가 사례 안에서 중복 | `문서 id 가 중복된다` |
| `items[].id` 가 중복 | `항목 id 가 중복된다` |
| `ads_own_pubid`: `own_pub_ids` 값이 `normalizeValue('adsense_pub', v)` 결과와 다르거나 중복 | `own_pub_ids 는 정규화된 값이어야 한다` |
| `whois_pre_privacy`: `records` 의 id 집합이 문서 id 집합과 다르거나 `records` 에 같은 id 가 둘 이상 | `records 는 문서마다 하나씩 있어야 한다` |
| `whois_pre_privacy`: `registrant.record_id` 가 `null` 이 아닌데 `public` 기록 id 가 아님 | `registrant.record_id 는 public 기록이어야 한다` |
| `whois_pre_privacy`: `record_id` 가 `null` 인데 name·org·email 중 `null` 이 아닌 것이 있음 | `record_id 가 null 이면 모든 필드가 null 이어야 한다` |
| `whois_pre_privacy`: `record_id` 가 문서 id 일 때, name·org·email 중 `null` 이 아닌 값이 그 문서 `text` 에 그대로 없음 (`text.includes(값)` 가 `false`) | `등록자 값이 기록 원문에 없다: <필드>` |
| `privacy_classify`: `expected.items` 의 id 집합이 `input.items` 의 id 집합과 다르거나 같은 id 가 둘 이상 | `expected.items 는 입력 항목마다 하나씩 있어야 한다` |
| `parking_classify`: `expected.documents` 의 id 집합이 문서 id 집합과 다르거나 같은 id 가 둘 이상 | `expected.documents 는 문서마다 하나씩 있어야 한다` |

### 민감도

- 사례 파일의 절대 경로에서 `\` 를 `/` 로 바꾸고 소문자로 만들었을 때 `/eval/private/` 를 포함하면 **비공개 파일**이다. 폴더가 아니라 파일마다 판정한다 (`--cases eval` 처럼 위 폴더를 줘도 `eval/private/` 아래 파일은 비공개다).
- 실행 때 사례의 실효 민감도: 비공개 파일이거나 `sensitivity` 가 `private` 면 `private`, 아니면 `fixture`.
- `private` 사례는 로컬 엔드포인트 모델에만 보낸다 (`docs/llm.md` **원격 전송 차단**).

## 픽스처 (`eval/fixtures/`)

- 과제마다 2건 이상. `sensitivity` 는 `fixture`.
- 문서 `label` 은 실제 사례와 같은 모양으로 쓴다: `ads.txt`, `main page`, `record <YYYY-MM-DD>`, `snapshot <YYYY-MM-DD>`.
- 가상 값만 쓴다: 도메인 `*.example`, AdSense ID `pub-0000000000000NNN`, IP 는 문서용 대역(`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, `2001:db8::/32`), 이메일 도메인 `*.example`, 사람·조직·대행 서비스 이름은 지어낸 것.
- 픽스처 안전 검사(테스트): 픽스처 파일 원문에서
  - `/\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|kr|to|me|tv|cc|xyz|site|top|info|biz|ru|cn|in)\b(?!\.?[a-z0-9-])/gi` 에 맞는 것은 모두 소문자로 바꿨을 때 허용 목록 `google.com`, `icann.org`, `www.icann.org`, `pagead2.googlesyndication.com` 중 하나여야 한다 (ads.txt·WHOIS·AdSense 로더의 공용 문구. 끝의 부정 전방 탐색은 `ns1.site.example` 같은 가상 도메인이 걸리지 않게 한다).
  - `/pub-\d{16}/g` 에 맞는 것은 모두 `pub-0000000000000` 로 시작해야 한다.
  - `/\b\d{1,3}(?:\.\d{1,3}){3}\b/g` 에 맞는 것은 모두 `192.0.2.`, `198.51.100.`, `203.0.113.` 중 하나로 시작해야 한다.
