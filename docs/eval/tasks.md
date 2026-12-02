# 평가 과제: 프롬프트·출력·채점

과제 목록은 `docs/eval.md`, 사례 형식(`input`/`expected`)은 `docs/eval/cases.md` (구현 `src/eval/cases.ts`).

## 프롬프트

모든 과제는 메시지 두 개를 보낸다: `system` = **공통 시스템 프롬프트**, `user` = 과제 템플릿에 자리표시자를 채운 것. 문구는 글자 그대로 쓴다 (끝 줄바꿈 없음).

### 공통 시스템 프롬프트

```text
You are an analyst who reads raw records about websites. Answer only from the provided documents. Never invent values that are not written in the documents. Reply with one JSON object in the requested format and nothing else.
```

### 자리표시자 채우기

- 템플릿의 `{{SITE}}`, `{{DOMAIN}}`, `{{SITE_HINT}}`, `{{DOCUMENTS}}`, `{{ITEMS}}` 를 정규식 `/\{\{(SITE|DOMAIN|SITE_HINT|DOCUMENTS|ITEMS)\}\}/g` 와 치환 함수로 **한 번에** 바꾼다 (채운 값 안의 `{{...}}` 는 다시 바꾸지 않는다).
- `{{DOCUMENTS}}`: 문서마다 아래 블록을 만들고 빈 줄 하나(`\n\n`)로 잇는다. 문서 순서는 사례 파일 순서 그대로.
  ```text
  <document id="{id}" label="{label}">
  {text}
  </document>
  ```
- `{{ITEMS}}`: 항목마다 `- {id} [{field}] {value}` 한 줄, `\n` 으로 잇는다.

### `ads_own_pubid`

```text
Task: find the Google AdSense publisher IDs that belong to the website {{SITE}} itself.

Background:
- ads.txt lists every seller allowed to sell the site's ad space. Most lines belong to ad exchanges, resellers and ad networks, not to the site owner. Ad networks also list their own accounts on DIRECT lines.
- The site's own ID is one that the site's pages load directly, for example data-ad-client="ca-pub-..." or google_ad_client in the page HTML. An ads.txt line alone does not prove that an ID belongs to the site.
- If no ID in the documents is used by the site itself, return an empty list.

Documents:
{{DOCUMENTS}}

Return JSON in this format:
{"own_pub_ids":[{"value":"pub-0000000000000000","quote":"exact text copied from a document that contains the value"}]}
The value must be written exactly as it appears inside the quote.
```

### `whois_pre_privacy`

```text
Task: read the WHOIS history of {{DOMAIN}} and find the registrant details recorded before privacy protection was applied.

For each record, decide its privacy:
- "public": the registrant contact shows the registrant's own name, organization or email.
- "hidden": the registrant contact is a privacy or proxy service, is redacted (for example "REDACTED FOR PRIVACY" or "Data Protected"), or is missing.

Then take the most recent "public" record by its date and copy its registrant name, organization and email. Use null for a field that the record does not show or that belongs to a privacy service. If no record is "public", set record_id and every field to null.

Records (not in date order):
{{DOCUMENTS}}

Return JSON in this format:
{"records":[{"id":"r1","privacy":"public"}],"registrant":{"record_id":"r1","name":{"value":"...","quote":"..."},"org":null,"email":{"value":"...","quote":"..."}}}
Include every record id exactly once. Every quote must be exact text copied from the chosen record, and every value must be written exactly as it appears inside its quote.
```

### `privacy_classify`

```text
Task: classify each contact value taken from the WHOIS record of {{DOMAIN}}.

Kinds:
- "operator": belongs to the domain's real registrant.
- "proxy_shared": belongs to a privacy or proxy service and is the same for all of its customers, such as the service name, its postal address, its general email or a generic agent name like "Whois Agent".
- "proxy_customer": issued by a privacy or proxy service but identifies one customer account, such as a customer number. It can link other domains of the same customer.
- "proxy_per_domain": issued by a privacy or proxy service for this domain only, such as a forwarding email alias created for this domain.
- "redacted": a placeholder that hides the value, such as "REDACTED FOR PRIVACY".
- "registrar": belongs to the registrar or reseller, such as its name, abuse contact or address, not to the registrant.

Record:
{{DOCUMENTS}}

Values to classify:
{{ITEMS}}

Return JSON in this format:
{"items":[{"id":"i1","kind":"proxy_shared"}]}
Include every value id exactly once.
```

### `parking_classify`

```text
Task: classify archived snapshots of {{DOMAIN}}. The investigated service is described as: {{SITE_HINT}}

States:
- "target_site": the investigated service itself is running (its own content, menus or branding).
- "other_site": a working website that is not the investigated service.
- "parked": a parking or ad landing page, such as a list of sponsored links or a "this domain is parked" notice.
- "for_sale": the domain is offered for sale or auction.
- "unavailable": an error page, an empty page, a suspension notice or a default web server page.

Snapshots:
{{DOCUMENTS}}

Return JSON in this format:
{"documents":[{"id":"d1","state":"parked"}]}
Include every snapshot id exactly once.
```

## 출력 스키마

LLM 응답은 `extractJsonObject` (`docs/llm.md` **JSON 추출**, 구현 `src/llm/json.ts`) 후 아래 zod 스키마로 검사한다. 추출 실패나 스키마 불일치는 그 사례 전체를 `format_error` 로 본다. 스키마는 추가 키를 허용한다 (zod 기본 동작, `strict` 쓰지 않음).

| 실패 | 사유 문자열 (`error`) |
|---|---|
| JSON 추출 실패 | `JSON 추출 실패: <extractJsonObject 의 error>` |
| 출력 스키마 불일치 | `출력 스키마 불일치: <첫 zod issue 의 path 를 . 로 이은 것, 비었으면 $>: <그 issue 의 message>` |
| 입력과 출력의 ID가 일대일로 대응하지 않음 | `출력 ID 불일치: <records, items, documents 중 해당 배열 이름>` |

```ts
const Quoted = z.object({ value: z.string(), quote: z.string() });
const AdsOutput = z.object({ own_pub_ids: z.array(Quoted) });
const WhoisOutput = z.object({
  records: z.array(z.object({ id: z.string(), privacy: z.enum(['public', 'hidden']) })),
  registrant: z.object({
    record_id: z.string().nullable(),
    name: Quoted.nullable(), org: Quoted.nullable(), email: Quoted.nullable(),
  }),
});
const PrivacyOutput = z.object({
  items: z.array(z.object({ id: z.string(), kind: z.enum([/* PrivacyKind 6개 */]) })),
});
const ParkingOutput = z.object({
  documents: z.array(z.object({ id: z.string(), state: z.enum([/* PageState 5개 */]) })),
});
```

## 채점

WHOIS의 `records`와 파킹의 `documents`는 입력 문서 ID를, 대행 분류의 `items`는 입력 항목 ID를 각각 한 번씩 포함해야 한다. 순서는 자유다. 채점 전에 중복·미등록·누락 ID가 하나라도 발견되면 사례 전체를 `format_error`로 기록하고 **실패 사례의 점수**를 적용한다.

인용 확인: `verifyQuote(text, quote, [value])` (`docs/pivot-model.md` **인용 검증**, 구현 `src/core/verify.ts`) 가 `ok` 면 "검증됨". 값 하나마다 `quoted` 를 1 늘리고, 검증 실패면 `unverified` 를 1 늘린다.

### `ads_own_pubid`

1. 출력 항목마다: 입력 문서 중 하나라도 `verifyQuote(문서 text, quote, [value])` 가 `ok` 면 검증됨. 검증된 항목만 `normalizeValue('adsense_pub', value)` 를 적용한다. 검증 실패이거나 정규화 실패인 항목은 `fp` +1.
2. 검증·정규화된 값 집합 P (중복 제거), 기대 집합 E: `tp` = \|P ∩ E\|, `fp` += \|P − E\|, `fn` = \|E − P\|.
3. `correct` = 검증 실패·정규화 실패 항목이 없고 P = E.

### `whois_pre_privacy`

1. 기대 `records` 마다 출력의 같은 id 의 `privacy` 가 같으면 `recordsCorrect` +1. `records` = 기대 기록 수.
2. 등록자 필드 `name`, `org`, `email` 마다 (`fields` = 3):
   - 기대 `null`, 출력 `null` → 맞음.
   - 기대 값 있음, 출력 있음 → 출력 `registrant.record_id` 의 문서에 대해 `verifyQuote(문서 text, quote, [value])` 가 `ok` 이고 (`record_id` 가 `null` 이거나 없는 문서 id 면 검증 실패), 비교값이 같으면 맞음. 비교값: `email` 은 `normalizeValue('email', ·)` 결과(실패면 다름), `name`·`org` 는 `normalizeValue('person_name', ·)` 결과(실패면 다름).
   - 그 밖 → 틀림.
   - 맞은 필드마다 `fieldsCorrect` +1.
   - 출력이 값(`null` 아님)을 낸 필드는 기대값과 상관없이 `quoted` +1, 위 방법으로 검증해 실패면 `unverified` +1.
3. `correct` = 모든 기록이 맞고, 출력 `record_id` 가 기대 `record_id` 와 같고, 세 필드가 모두 맞음.

### `privacy_classify`

1. 기대 항목마다 출력의 같은 id 의 `kind` 가 같으면 `itemsCorrect` +1. `items` = 기대 항목 수.
2. `nonOperator` = 기대 `kind` 가 `operator` 가 아닌 항목 수. `falseOperator` = 그중 출력이 `operator` 인 수.
3. `customer` = 기대 `kind` 가 `proxy_customer` 인 항목 수. `customerHit` = 그중 출력도 `proxy_customer` 인 수.
4. `correct` = 모든 항목이 맞음.

### `parking_classify`

1. 기대 문서마다 출력의 같은 id 의 `state` 가 같으면 `docsCorrect` +1. `docs` = 기대 문서 수.
2. `nonTarget` = 기대 `state` 가 `target_site` 가 아닌 문서 수. `falseTarget` = 그중 출력이 `target_site` 인 수.
3. `correct` = 모든 문서가 맞음.

정규화(`normalizeValue`, 구현 `src/core/normalize.ts`)는 인용 검증을 통과한 원래 값에만 적용한다.

### 실패 사례의 점수

`format_error`, `request_failed` 사례는 출력이 비었다고 보고 채점한다: 기대 값은 모두 놓친 것(`fn`, 맞은 수 0), `fp`·`falseOperator`·`falseTarget`·`quoted`·`unverified` 는 0. `blocked` 사례는 어떤 지표에도 넣지 않는다.
