# 피봇 모델

전역 그래프의 자료 모델. 엔티티는 사건(case)에 속하지 않는다. 같은 값은 어느 사건에서 나와도 한 엔티티다. 사건은 시드(L0)와 범위만 가진다.

phase 0 구현 범위: **엔티티 유형**, **층위**, **술어**, **근거 종류**, **정규화**, **인용 검증**, **독립 그룹**, **저장 스키마**. 나머지 절(공용값, 확장, 진척)은 phase 1 이후 설계 기준이다.

## 엔티티 유형

`layer` 는 유형으로 정해진다 (아래 **층위**). 정규화 규칙은 **정규화** 절.

| type | 뜻 | layer |
|---|---|---|
| `domain` | 도메인·호스트 이름 | 0 |
| `url` | 페이지 주소 | 0 |
| `ip` | IPv4·IPv6 주소 | 1 |
| `asn` | 자율 시스템 번호 | 1 |
| `nameserver` | 네임서버 호스트 | 1 |
| `cert_sha256` | TLS 인증서 SHA-256 지문 | 1 |
| `hosting` | 호스팅·CDN 사업자 이름 | 1 |
| `registrar` | 도메인 등록 대행사 이름 | 1 |
| `adsense_pub` | Google AdSense 게시자 ID | 2 |
| `analytics_id` | Google Analytics ID (UA-, G-) | 2 |
| `gtm_id` | Google Tag Manager 컨테이너 ID | 2 |
| `favicon_hash` | 파비콘 해시 | 2 |
| `email` | 이메일 주소 | 3 |
| `telegram` | 텔레그램 사용자·채널 이름 | 3 |
| `discord_invite` | 디스코드 초대 코드 | 3 |
| `phone` | 전화번호 | 3 |
| `crypto_wallet` | 가상자산 지갑 주소 | 3 |
| `person_name` | 기록에 적힌 사람 이름 | 4 |
| `org_name` | 기록에 적힌 조직 이름 | 4 |
| `privacy_customer` | 비공개 대행 서비스의 고객 번호가 든 값 | 4 |
| `person` | 사람이 검토한 신원 후보 | 5 |

## 층위

층위는 **신원 근접도**다. 엔티티의 속성이고, 연결(assertion)에는 층위 제약이 없다. L0 에서 L3 로 바로 이어지는 연결(예: 페이지 본문의 텔레그램 주소)도 정상이다. 건너뛴 층위는 나중에 교차검증 기회로 쓴다 (phase 3).

| layer | 이름 | 뜻 |
|---|---|---|
| 0 | 서비스 | 조사 대상 서비스 자체 |
| 1 | 인프라 | 서비스를 올린 기반. 대개 여러 고객이 함께 쓴다 |
| 2 | 운영 설정 | 운영자가 고른 계정·설정 ID |
| 3 | 운영 창구 | 운영자에게 닿는 연락·결제 창구 |
| 4 | 명의 기록 | 등록·계정에 남은 이름 기록 |
| 5 | 신원 후보 | 사람이 검토하는 실존 인물 후보. 시스템은 후보와 근거 경로까지만 낸다 |

엔티티의 판단 속성:

| 속성 | 값 | 기본값 | 정하는 쪽 |
|---|---|---|---|
| `control` | `operator`, `third_party`, `unknown` | `unknown` | LLM 판정 또는 사람 (phase 1) |
| `specificity` | `unique`, `narrow`, `broad`, `unknown` | `unknown` | 코드 계산 (phase 1, **공용값** 절) |

## 술어

`subject` 유형과 `object` 유형이 표에 없는 조합이면 저장하지 않는다 (`predicate_not_allowed`).

| predicate | subject 유형 | object 유형 | 뜻 |
|---|---|---|---|
| `resolves_to` | `domain` | `ip` | DNS 응답 |
| `uses_nameserver` | `domain` | `nameserver` | NS 기록 |
| `registered_via` | `domain` | `registrar` | 등록 대행사 |
| `hosted_by` | `domain`, `ip` | `hosting` | 호스팅·CDN 사업자 |
| `in_asn` | `ip` | `asn` | IP 의 ASN |
| `serves_cert` | `domain`, `ip` | `cert_sha256` | 그 호스트가 내준 인증서 |
| `cert_names` | `cert_sha256` | `domain` | 인증서 SAN/CN 의 이름 |
| `embeds` | `domain`, `url` | `adsense_pub`, `analytics_id`, `gtm_id`, `favicon_hash` | 페이지가 직접 불러 쓰는 ID |
| `lists_seller` | `domain` | `adsense_pub` | ads.txt 판매자 행. **`embeds` 와 다르다** (project1 B1) |
| `links_to` | `domain`, `url` | `domain`, `url`, `telegram`, `discord_invite` | 페이지 안 링크 |
| `contact` | `domain`, `url` | `email`, `telegram`, `discord_invite`, `phone` | 연락처로 안내된 값 |
| `payment` | `domain`, `url` | `crypto_wallet` | 결제·후원 주소 |
| `registrant` | `domain` | `person_name`, `org_name`, `email`, `phone`, `privacy_customer` | WHOIS 등록 정보 |
| `redirects_to` | `domain`, `url` | `domain`, `url` | 리다이렉트 |

`role` 은 `registrant` 술어에서만 쓴다: `registrant`, `admin`, `tech`, `billing`. `registrant` 술어는 `role` 이 이 넷 중 하나여야 하고 (`null`·생략이면 `invalid_role`), 다른 술어는 `role` 이 `null` 이거나 생략이어야 한다 (아니면 `invalid_role`).

## 근거 종류

| kind | 뜻 | `sourceUrl` | `provider` |
|---|---|---|---|
| `web_page` | 직접 가져온 웹 응답 | 필수 | 없음 |
| `archived_page` | 보존 사본 (Wayback 등) | 필수 | 없음 |
| `api_response` | 상용·공개 API 응답 | 선택 | 필수 (`/^[a-z0-9_-]{1,40}$/`) |
| `dns_answer` | DNS 응답 | 선택 | 없음 |
| `ct_record` | 인증서 투명성 기록 | 선택 | 없음 |
| `manual_capture` | 사람 Chrome 에서 캡처한 페이지 (phase 4) | 선택 | 없음 |

`sourceUrl` 은 `http:` 또는 `https:` 로 시작하는 URL 이어야 한다. 표의 필수·없음 조건을 어기면 저장하지 않는다 (`invalid_evidence`).

## 정규화

`normalizeValue(type, raw)` 는 `{ ok: true, value }` 또는 `{ ok: false, error }` 를 돌려준다. 규칙은 위에서 아래 순서로 적용한다. "실패"는 `{ ok: false }` 다. 예외를 던지지 않는다.

| type | 규칙 |
|---|---|
| `domain`, `nameserver` | trim → 끝의 `.` 하나 제거 → 소문자 → 호스트에 `/`, `\`, `?`, `#` 중 하나가 있거나 `isIP`가 0이 아니면 실패 → `domainToASCII` → 빈 문자열이면 실패 → 결과의 `isIP` 가 0 이 아니면 실패 (`127.1` 같은 축약 IPv4) → `/^[a-z0-9_.-]+$/` 가 아니면 실패 → 점이 없으면 실패 → 빈 레이블이 있거나 레이블이 63자를 넘거나 전체가 253자를 넘으면 실패 |
| `url` | trim → `new URL(raw)` 가 예외면 실패 → protocol 이 `http:`, `https:` 가 아니면 실패 → `hash` 를 빈 문자열로 → `href` |
| `ip` | trim → `%` 가 있으면 실패 → `isIP` 4 면 그대로 → `isIP` 6 이면 `` new URL(`http://[${v}]`).hostname `` 에서 앞뒤 대괄호를 뗀 값 → `isIP` 0 이면 실패 |
| `asn` | trim → 대문자 → 앞의 `AS` 하나 제거 → `/^\d{1,10}$/` 가 아니면 실패 → 정수로 바꿔 4294967295 를 넘으면 실패 → `AS` + 정수의 10진 문자열 |
| `cert_sha256` | 공백과 `:` 모두 제거 → 소문자 → `/^[0-9a-f]{64}$/` 가 아니면 실패 |
| `adsense_pub` | trim → 소문자 → 앞의 `ca-` 하나 제거 → `/^pub-\d{16}$/` 가 아니면 실패 |
| `analytics_id` | trim → 대문자 → `/^UA-\d{4,10}-\d{1,4}$/` 또는 `/^G-[A-Z0-9]{6,12}$/` 가 아니면 실패 |
| `gtm_id` | trim → 대문자 → `/^GTM-[A-Z0-9]{4,10}$/` 가 아니면 실패 |
| `favicon_hash` | trim → `/^-?\d{1,11}$/` 이면 그대로 → `/^[0-9a-fA-F]{32,64}$/` 이면 소문자 → 아니면 실패 |
| `email` | trim → `@` 가 정확히 하나가 아니면 실패 → 로컬부가 비었거나 공백을 포함하면 실패 → 로컬부 소문자 + `@` + 도메인부에 `domain` 규칙 (실패면 실패) |
| `telegram` | trim → 앞의 `https://` 또는 `http://` 제거 → 앞의 `t.me/` 또는 `telegram.me/` 제거 → 앞의 `@` 제거 → 끝의 `/` 제거 → 소문자 → `/^[a-z][a-z0-9_]{4,31}$/` 가 아니면 실패 |
| `discord_invite` | trim → 앞의 `https://` 또는 `http://` 제거 → 앞의 `discord.gg/` 또는 `discord.com/invite/` 제거 → 끝의 `/` 제거 → `/^[A-Za-z0-9-]{2,32}$/` 가 아니면 실패 (대소문자 유지) |
| `phone` | trim → `/^\+?[\d\s\-.()]+$/` 가 아니면 실패 → 앞에 `+` 가 있었는지 기억 → 숫자만 남김 → 7~15자리가 아니면 실패 → (`+` 였으면 `+`) + 숫자 |
| `crypto_wallet` | trim → `/^0x[0-9a-fA-F]{40}$/` 이면 소문자 → `/^[A-Za-z0-9]{25,90}$/` 이면 그대로 → 아니면 실패 |
| `hosting`, `registrar`, `person_name`, `org_name`, `privacy_customer`, `person` | `normalize('NFKC')` → 공백 연속(`/\s+/g`)을 공백 하나로 → trim → 소문자 → 길이 1~200 이 아니면 실패 |

정규화 예 (테스트에 그대로 쓴다):

| type | 입력 | 결과 |
|---|---|---|
| `domain` | `" Example.COM. "` | `example.com` |
| `domain` | `"한국.example"` | `xn--3e0b707e.example` |
| `domain` | `"192.0.2.1"` | 실패 |
| `domain` | `"localhost"` | 실패 |
| `domain` | `"127.1"` | 실패 |
| `url` | `"HTTPS://Example.COM:443/a?b=1#x"` | `https://example.com/a?b=1` |
| `url` | `"ftp://example.com/"` | 실패 |
| `ip` | `"2001:DB8:0:0:0:0:0:1"` | `2001:db8::1` |
| `ip` | `"198.51.100.7"` | `198.51.100.7` |
| `asn` | `"as013335"` | `AS13335` |
| `cert_sha256` | 64자리 16진을 `:` 로 2자리씩 나눈 대문자 문자열 | `:` 없는 소문자 64자 |
| `adsense_pub` | `"ca-pub-0000000000000001"` | `pub-0000000000000001` |
| `adsense_pub` | `"pub-123"` | 실패 |
| `analytics_id` | `"g-abc123def0"` | `G-ABC123DEF0` |
| `email` | `"Admin@Example.COM"` | `admin@example.com` |
| `email` | `"a@b@example.com"` | 실패 |
| `telegram` | `"https://t.me/Example_Channel"` | `example_channel` |
| `phone` | `"+82 10-0000-0000"` | `+821000000000` |
| `crypto_wallet` | `"0xABCDEF0000000000000000000000000000000001"` | `0xabcdef0000000000000000000000000000000001` |
| `org_name` | `"  Example   Holdings LLC "` | `example holdings llc` |

엔티티는 `(type, value)` 가 같으면 하나다. 처음 저장할 때의 trim 한 원래 값을 `display` 로 남긴다.

## 인용 검증

LLM 이나 어댑터가 낸 연결 후보는 **원문에 그대로 있는 인용**과 **인용 안에 그대로 있는 원래 값(raw)** 을 가져야 한다. 정규화한 값이 아니라 원문에 적힌 모양 그대로의 값을 raw 로 받고, 정규화는 검증을 통과한 raw 에 코드가 적용한다.

```ts
function normalizeForQuote(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}
```

`verifyQuote(evidenceText, quote, raws)` 는 아래 순서로 검사하고 처음 걸린 실패를 돌려준다.

| 순서 | 조건 | 결과 코드 |
|---|---|---|
| 1 | `normalizeForQuote(quote)` 가 빈 문자열 | `empty_quote` |
| 2 | `normalizeForQuote(quote).length > 500` | `quote_too_long` |
| 3 | `normalizeForQuote(evidenceText)` 가 `normalizeForQuote(quote)` 를 포함하지 않음 | `quote_not_in_evidence` |
| 4 | `raws` 중 `normalizeForQuote(raw)` 가 빈 문자열인 것이 있음 | `empty_value` (`index` = 그 raw 의 위치) |
| 5 | `raws` 중 `normalizeForQuote(quote)` 에 `normalizeForQuote(raw)` 가 포함되지 않는 것이 있음 | `value_not_in_quote` (`index` = 그 raw 의 위치) |
| — | 모두 통과 | `ok` |

- 비교는 대소문자를 구분한다. 공백 차이만 무시한다.
- HTML 엔티티·URL 인코딩을 풀지 않는다. 원문에 `&amp;` 로 있으면 인용도 `&amp;` 여야 한다.
- 근거 원문 텍스트는 근거 바이트를 `new TextDecoder('utf-8', { fatal: false })` 로 디코딩한 문자열이다.

연결 저장 규칙 (store `addAssertion`). 이 순서대로 검사하고 처음 걸린 사유로 거절한다. 그 전에 `createdBy` 가 `code`, `human`, `/^llm:[a-z0-9][a-z0-9._-]{0,63}$/` 중 하나가 아니면 아무것도 쓰지 않고 `TypeError` 를 던진다 (거절 사유가 아니라 호출 오류).

1. 근거가 없으면 `evidence_not_found`.
2. 술어 표에 없는 유형 조합이면 `predicate_not_allowed`. 그다음 `role` 규칙 위반이면 `invalid_role`.
3. `validFrom`·`validTo` 는 `null`(또는 생략)이거나 `YYYY-MM-DD` 형식의 실제 날짜이고, 둘 다 있으면 `validFrom <= validTo` 다. 아니면 `invalid_date`.
4. `verifyQuote(근거 텍스트, quote, [object.raw])` 가 `ok` 가 아니면 그 결과 코드. object raw 는 반드시 인용 안에 있어야 한다.
5. subject 또는 object 정규화가 실패하면 `invalid_value`.
6. subject 연결: `verifyQuote(근거 텍스트, quote, [subject.raw])` 가 `ok` 이거나, 정규화한 subject 의 `(type, value)` 가 근거의 `subject` 엔티티와 같으면 연결됨 (예: 사이트 A 의 ads.txt 행에는 A 의 도메인이 없다). 둘 다 아니면 `subject_not_linked`.
7. 모두 통과하면 엔티티를 upsert 하고 연결을 저장한다.

거절도 기록한다: `assertion_rejected` 이벤트에 결과 코드와 근거 ID 를 남긴다 (24/7 운영에서 환각 비율을 재는 자료).

## 독립 그룹

같은 연결을 받치는 근거들이 서로 다른 출처에서 왔는지 판단하는 키. `independenceGroup(evidence)` 는 아래 표로 계산한다. 호스트는 `new URL(sourceUrl).hostname` 이다.

| kind | 조건 | 그룹 |
|---|---|---|
| `web_page`, `manual_capture` | `sourceUrl` 있음 | `web:<호스트>` |
| `manual_capture` | `sourceUrl` 없음 | `manual` |
| `archived_page` | `sourceUrl` 이 `/^https?:\/\/web\.archive\.org\/web\/[^/]+\/(.+)$/` 에 맞고 캡처 그룹이 `http://` 또는 `https://` 로 시작하며 `new URL` 로 해석되고 호스트가 비지 않음 | `web:<원래 URL 의 호스트>` |
| `archived_page` | 그 밖 | `archive:<호스트>` |
| `api_response` | — | `api:<provider>` |
| `dns_answer` | — | `dns` |
| `ct_record` | — | `ct` |

보존 사본과 원 사이트 응답은 같은 출처(운영자가 만든 페이지)로 보아 같은 그룹이다.

## 저장 스키마

`schema_version` 2. 모든 시각 칸은 UTC ISO 문자열이다. 버전 1을 열면 각 이벤트의 해시 연결과 `sqlite_sequence`에 남은 마지막 할당 번호를 확인한 뒤, 한 트랜잭션에서 감사 기준값을 만들고 버전을 올린다. 검증에 실패하면 이관을 중단하고 롤백한다.

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE audit_head (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1), seq INTEGER NOT NULL, hash TEXT NOT NULL
);
CREATE TABLE cases (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE case_seeds (
  case_id TEXT NOT NULL REFERENCES cases(id), entity_id TEXT NOT NULL REFERENCES entities(id),
  PRIMARY KEY (case_id, entity_id)
);
CREATE TABLE evidence (
  id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, kind TEXT NOT NULL,
  source_url TEXT, provider TEXT, subject_entity_id TEXT REFERENCES entities(id),
  fetched_at TEXT NOT NULL, content_type TEXT, byte_length INTEGER NOT NULL,
  independence_group TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE entities (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, value TEXT NOT NULL, display TEXT NOT NULL,
  layer INTEGER NOT NULL, control TEXT NOT NULL, specificity TEXT NOT NULL,
  first_seen_at TEXT NOT NULL, UNIQUE (type, value)
);
CREATE TABLE assertions (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES entities(id), predicate TEXT NOT NULL,
  object_id TEXT NOT NULL REFERENCES entities(id), evidence_id TEXT NOT NULL REFERENCES evidence(id),
  quote TEXT NOT NULL, role TEXT, valid_from TEXT, valid_to TEXT,
  independence_group TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE ledger (
  id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE, provider TEXT NOT NULL, method TEXT NOT NULL,
  params_json TEXT NOT NULL, case_id TEXT, state TEXT NOT NULL, attempts INTEGER NOT NULL,
  reserved_units INTEGER NOT NULL, actual_units INTEGER, reserved_at TEXT NOT NULL,
  settled_at TEXT, note TEXT
);
CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, at TEXT NOT NULL,
  type TEXT NOT NULL, payload_json TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE INDEX idx_assertions_subject ON assertions(subject_id);
CREATE INDEX idx_assertions_object ON assertions(object_id);
CREATE INDEX idx_ledger_provider_time ON ledger(provider, reserved_at);
```

- `created_by` 는 `code`, `human`, 또는 `llm:<모델 id>` 다.
- 근거 바이트는 `<evidenceDir>/<sha256 앞 2자>/<sha256>.bin` 에 저장한다. 같은 sha256 파일이 이미 있으면 다시 쓰지 않는다. 같은 바이트를 다른 시각에 받으면 근거 행은 따로 생긴다.
- 원문 읽기, 인용 검증, 기존 파일 재사용 시 실제 바이트의 SHA-256을 대조한다. 불일치하면 `EvidenceIntegrityError`로 손상을 보고하고 진행 중인 저장 트랜잭션을 롤백한다.

### 이벤트와 감사 해시 체인

store 의 모든 쓰기는 같은 트랜잭션 안에서 아래 이벤트를 추가한다 (한 번의 쓰기가 여러 이벤트를 남길 수 있다. 예: `addAssertion` → 새 엔티티마다 `entity_added`, 그다음 `assertion_added`). 장부 이벤트는 store 의 장부 쓰기가 새 상태에 맞춰 남긴다: 새 행·`reserved` 로 갱신 → `ledger_reserved`, `settled` → `ledger_settled`(`overrun` = `actual_units > reserved_units`), `released` → `ledger_released`, `unknown` → `ledger_unknown`. `gate_refused` 는 관문이 `appendEvent` 로 남긴다.

| 이벤트 type | 언제 | payload |
|---|---|---|
| `case_created` | 사건 생성 | `{ caseId, label, seedEntityIds }` |
| `evidence_added` | 근거 저장 | `{ evidenceId, sha256, kind }` |
| `entity_added` | 새 엔티티 (기존 엔티티 재사용은 기록하지 않음) | `{ entityId, type, value }` |
| `assertion_added` | 연결 저장 | `{ assertionId, subjectId, predicate, objectId, evidenceId }` |
| `assertion_rejected` | 연결 거절 | `{ reason, evidenceId, predicate }` |
| `ledger_reserved` | 관문 예약 | `{ ledgerId, provider, method, requestKey, units }` |
| `ledger_settled` | 정산 | `{ ledgerId, actualUnits, overrun }` |
| `ledger_released` | 호출 실패·미과금 확인 | `{ ledgerId }` |
| `ledger_unknown` | 결과 불명 | `{ ledgerId, note }` |
| `gate_refused` | 관문 거절 | `{ provider, method, requestKey, decision }` |

이벤트 해시는 `hash = sha256Hex(prev_hash + "\n" + canonicalJson({ id, at, type, payload }))`다. 첫 이벤트의 `prev_hash`는 `"0"` 64개다. `audit_head`의 단일 행에는 마지막 이벤트의 시퀀스와 해시를 저장한다. 빈 로그는 시퀀스 0과 0으로 채운 해시를 쓴다. 이벤트 추가 전 현재 끝 행을 기준값과 대조하고, 이벤트와 새 기준값을 같은 트랜잭션으로 기록한다.

`verifyAuditChain()`은 같은 읽기 트랜잭션에서 이벤트를 시퀀스 순서대로 재계산하고 마지막 시퀀스와 해시를 기준값과 대조한다. 중간 연결이 깨지면 해당 행, 끝부분이 유실되면 남은 마지막 시퀀스 바로 다음 번호를 `{ ok: false, seq }`로 돌려준다. 모두 일치하면 `{ ok: true }`다. 기준값을 같은 DB에 두므로 로그 행의 우발적 유실을 탐지한다. DB 전체를 이전 시점으로 복원하거나 로그와 기준값을 함께 변조한 경우의 검증에는 외부에 보관한 기준값이 필요하다.

`canonicalJson(value)`: 객체 키를 JavaScript 기본 정렬(`Array.prototype.sort()`)로 정렬하고 재귀 적용, 배열 순서 유지, 공백 없음, 값이 `undefined` 인 객체 속성은 뺀다. 유한하지 않은 숫자, `bigint`, 함수, `symbol`, `undefined` 자체(최상위·배열 원소), 평범한 객체가 아닌 객체(프로토타입이 `Object.prototype` 도 `null` 도 아닌 것: `Date`, `Uint8Array`, `Map`, 클래스 인스턴스 등. 배열은 허용)는 `TypeError` 를 던진다.

## 공용값 (phase 1)

여러 무관한 서비스가 함께 쓰는 값(Cloudflare 네임서버, 비공개 대행 서비스의 공용 주소, 파킹 서비스 IP 등)은 운영자 단서가 아니다. phase 1 에서 다음 두 가지로 `specificity` 를 정한다.

1. 알려진 공용값 목록 (공개 서비스 이름·호스트만. 조사 값은 넣지 않는다)
2. 그래프 계산: 서로 다른 사건의 L0 엔티티 몇 개와 이어졌는지

경계 수치는 phase 1 설계에서 평가 결과를 보고 정한다.

## 확장과 진척 (phase 1~3)

- 확장(expansion) = (피봇 엔티티, 방법, 인자 해시). 같은 키는 다시 실행하지 않는다. 결과로 새 엔티티 수·새 연결 수·비용을 남긴다.
- 방법 카탈로그는 입력 유형 → 출력 유형으로 적는다 (`docs/integrations.md`).
- 진척 = control 이 `operator` 이고 specificity 가 `broad` 가 아닌 엔티티 중 최고 층위 + 그 엔티티까지 서로 다른 독립 그룹을 거치는 경로 수.
- 산출 0 이 이어지는 피봇은 소진 처리하고, 막힘이 감지되면 발상 모드로 간다 (`docs/hypothesis-engine.md`).
