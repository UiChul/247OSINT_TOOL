# ARCHITECTURE

이 문서는 전체 목표 구조(모든 phase)와 phase 0 에서 실제로 만드는 부분을 구분해 적는다. phase 0 에서 만드는 폴더는 **phase 0 디렉터리** 절에 있다. 나머지는 다음 phase 설계의 기준이며, 지금 구현하지 않는다.

## 1. 역할

| 담당 | 맡는 일 | 맡지 않는 일 |
|---|---|---|
| 코드 (결정적 모듈) | 저장, 정규화, 인용 검증, 요청 키·장부·한도, 그래프 계산(층위·독립 경로·프런티어 재료), 실행 예약, 외부 호출 어댑터 | 문맥 판단 (이 값이 운영자 것인가, 이 페이지가 파킹인가) |
| 로컬 LLM (24/7) | 무료 공개 자료를 끝없이 읽고 피봇 후보·판정을 인용과 함께 낸다 | 유료 호출 결정, 신원 확정 |
| 상용 LLM (GPT, 드물게) | 막혔을 때 발상, L5 후보 검토 보조, 유료 조회 필요성 판단 | 대량 읽기 |
| 사람 | 범위·한도 설정, CAPTCHA·로그인 위임 처리, L5 검토, 평가 정답 작성 | — |

"코드"는 LLM 없이 같은 입력에 항상 같은 결과를 내는 TypeScript 모듈을 말한다. 코드가 LLM 출력을 받아들이기 전에 반드시 검사(스키마, 인용 검증, 관문)를 거친다.

## 2. 목표 런타임 구성 (phase 1~5)

```
                         ┌───────────────── osint-core (Node 상주 서비스) ─────────────────┐
 사이트 목록 ──▶ cases ──▶│ runner ──▶ frontier ──▶ expansion ──▶ adapters ──▶ evidence      │
                         │   ▲            ▲             │             │            │         │
                         │   │       graph 계산          ▼             ▼            ▼         │
                         │ events ◀── store(SQLite) ◀── verify ◀── llm reader ◀── 원문       │
                         │                               ▲                                  │
                         │                     gate (요청 키·장부·한도·범위)                 │
                         └───────────────▲──────────────────────────▲──────────────────────┘
                                         │                          │
                         llama-server (127.0.0.1, 24/7)     송신 경로 ─▶ 공개 웹 / API / Wayback
                         GPT API (allowRemote, 드물게)       headless Chromium (격리)
                                                            사람 Chrome (전용 프로필, CDP) ◀─ 사람 위임 대기열
```

| 구성 요소 | phase | 설명 |
|---|---|---|
| store | 0 | SQLite(`node:sqlite`, WAL) + 원문 바이트 파일(내용 주소). 엔티티·연결·근거·장부·이벤트(해시 체인) |
| verify / normalize | 0 | 인용 검증, 값 정규화 (`docs/pivot-model.md`) |
| gate | 0 (골격) | 요청 키, 예약→정산 장부, 일·월 한도 (`docs/gate.md`). phase 2 에 범위·과금 규칙 추가 |
| llm client | 0 | OpenAI 호환 chat completions, 원격 전송 차단 (`docs/llm.md`) |
| eval | 0 | 로컬 LLM 판단 평가 (`docs/eval.md`) |
| adapters (무료) | 1 | HTTP 페이지, Wayback CDX/사본, crt.sh, DNS, ads.txt, JS 번들 (`docs/integrations.md`) |
| runner | 1 | 이벤트 기반 실행기: outbox 테이블, lease + heartbeat, 재시작 복구 |
| llm reader | 1 | 원문을 읽고 피봇 후보·판정을 인용과 함께 출력 → verify → store |
| adapters (유료) | 2 | DomainTools, Shodan. 관문 과금 규칙과 함께 |
| frontier / hypothesis | 3 | 프런티어 순위, 막힘 감지, 발상 모드 (`docs/hypothesis-engine.md`) |
| browser | 4 | headless Playwright Chromium(무인), 사람 Chrome + CDP + `capture_page`(위임) |
| MCP 게이트웨이 | 4 | 대화형 에이전트(Codex 등)가 같은 도구를 관문을 거쳐 쓰는 입구 |
| service / scorecard | 5 | 24/7 상주, 일일 성적표, 에이전트 작성 스크립트 샌드박스 |

## 3. 데이터 흐름 (목표)

1. 사람이 사이트 목록으로 case(L0 시드)를 만든다.
2. runner 가 프런티어에서 피봇 하나와 확장 방법 하나를 고른다. 같은 (피봇, 방법, 인자 해시) 는 다시 실행하지 않는다.
3. 어댑터가 원문을 가져온다. 유료·원격 호출은 반드시 gate 를 거친다.
4. 원문은 store 가 바이트 그대로 저장한다 (evidence).
5. 로컬 LLM 이 원문을 읽고 `{주어, 술어, 목적어, 인용}` 후보와 판정(control, 파킹 여부 등)을 낸다.
6. verify 가 인용을 원문과 대조한다. 통과한 것만 assertion 으로 저장한다. 실패는 `assertion_rejected` 이벤트로 남긴다.
7. graph 계산이 층위·독립 경로·산출률을 갱신하고 프런티어 순위 재료를 만든다.
8. 산출 0 이 이어지면 막힘으로 보고 발상 모드로 넘어간다 (phase 3).

## 4. phase 0 디렉터리

```
src/
  core/        순수 로직 (fs·sqlite·fetch·시계·난수·환경 변수 금지)
    types.ts       엔티티 유형·층위·술어·근거 종류 표와 타입
    normalize.ts   값 정규화
    hash.ts        canonicalJson, sha256Hex
    verify.ts      인용 검증
    independence.ts 독립 그룹 계산
    window.ts      KST 일·월 구간 계산 (관문 한도용)
    request-key.ts 관문 요청 키
  store/       SQLite + 근거 파일. Store 인터페이스
  gate/        요청 키 판정, 예약·정산, 한도
  llm/         모델 설정, OpenAI 호환 클라이언트, JSON 추출
  eval/        평가 사례 로드, 과제(프롬프트·스키마·채점), 실행기, 보고서, CLI
eval/
  fixtures/    가상 값 평가 사례 (git 포함)
  private/     실제 값 평가 사례 (git 제외)
  results/     평가 결과 (git 제외)
  models.json  모델 엔드포인트 설정 (비밀값 없음, git 포함)
data/          운영 DB·근거 파일 (git 제외, phase 1 부터 사용)
```

## 5. 의존 방향

```
eval ──▶ llm ──▶ core
  │  └─▶ store ─▶ core
  │  └─▶ gate ──▶ store, core
  └────▶ core
```

- `core` 는 아무 폴더도 import 하지 않는다.
- `store` 는 `core` 만, `llm` 은 `core` 만, `gate` 는 `store`·`core` 만 import 한다.
- 역방향 import 는 ESLint 가 막는다 (`docs/SETUP.md` **ESLint 규칙**).

## 6. 주입

모든 시각·ID·네트워크·환경 변수는 진입점(`src/eval/cli.ts`, phase 1 의 서비스 진입점)에서 만들어 주입한다.

| 주입값 | 타입 | 운영 값 | 테스트 값 |
|---|---|---|---|
| `now` | `() => Date` | `() => new Date()` | 고정 시각 또는 호출마다 1초씩 증가 |
| `newId` | `(prefix: IdPrefix) => string` | `` `${prefix}_${randomUUID().replaceAll('-', '')}` `` | `` `${prefix}_${n}` `` (n 은 1부터 증가) |
| `fetch` | `typeof fetch` | `globalThis.fetch` | 가짜 함수 |
| `env` | `Readonly<Record<string, string \| undefined>>` | `process.env` | 객체 리터럴 |
| `sleep` | `(ms: number) => Promise<void>` | `setTimeout` 기반 | 즉시 resolve + 호출 기록 |

ID 접두사(`IdPrefix`):

| 접두사 | 대상 |
|---|---|
| `case` | 사건 |
| `ev` | 근거 |
| `en` | 엔티티 |
| `as` | 연결(assertion) |
| `lg` | 관문 장부 |
| `evt` | 이벤트 |
| `run` | 평가 실행 (phase 0 에서는 쓰지 않는다. 실행 ID 는 시각으로 만든다) |

시각 문자열은 저장할 때 모두 UTC ISO 8601 (`Date.prototype.toISOString()`) 이다. 날짜만 있는 값(`valid_from` 등)은 `YYYY-MM-DD` 이다.
