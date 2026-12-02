# 평가 실행·지표·보고서

과제 목록은 `docs/eval.md`, 채점 수치(`counts`)의 이름과 계산은 `docs/eval/tasks.md` **채점**. 이 문서의 "문자열 오름차순" 은 UTF-16 코드 단위 비교(`a < b`)다. `localeCompare` 를 쓰지 않는다.

## 결과 종류 (`outcome`)

| outcome | 뜻 | CLI 표시 | `error` 값 |
|---|---|---|---|
| `correct` | 채점 `correct` | `정답` | `null` |
| `wrong` | 채점했으나 `correct` 아님 | `오답` | `null` |
| `format_error` | JSON 추출 실패, 출력 스키마 불일치 또는 출력 ID 불일치 | `형식 오류` | `docs/eval/tasks.md` **출력 스키마** 의 사유 문자열 그대로 |
| `request_failed` | 클라이언트 `ok: false` (`blocked_remote` 제외) | `요청 실패` | `<error.kind>: <error.message>` |
| `blocked` | 실행기가 원격 전송 차단으로 요청하지 않음, 또는 클라이언트가 `blocked_remote` 를 돌려줌 | `전송 차단` | `원격 전송 차단` |

## 실행

- 모델 × 사례를 모델 순(설정 파일 순서), 사례 순(`id` 문자열 오름차순)으로 **하나씩 차례로** 실행한다. 동시 실행하지 않는다.
- 사례의 실효 민감도(`docs/eval/cases.md` **민감도**, `loadCaseDir` 가 준 `LoadedCase.sensitivity`)가 `private` 이고 모델이 원격 엔드포인트면 요청을 만들지 않고 `blocked`.
- 실행 ID: `now()` 의 UTC 시각으로 `YYYYMMDD-HHmmss` (예: `20261202-031500`).
- 출력 폴더: `<out>/<실행 ID>/` (기본 `<out>` = `eval/results`). 파일 `results.jsonl`, `report.md`. 상대 경로는 실행 위치(cwd) 기준이다. CLI 에 찍는 경로는 `path.join(<out 값 그대로>, <실행 ID>[, <파일 이름>])`.
- `results.jsonl` 은 사례 하나가 끝날 때마다 한 줄(`JSON.stringify(line) + '\n'`)씩 덧붙인다. 긴 실행이 중간에 멈춰도 끝난 결과는 남는다. `report.md` 는 모든 사례가 끝난 뒤 쓴다.

`results.jsonl` 한 줄 = 모델 × 사례 하나:

```ts
interface EvalResultLine {
  runId: string; modelId: string; caseId: string; task: TaskId; sensitivity: Sensitivity;
  outcome: 'correct' | 'wrong' | 'format_error' | 'request_failed' | 'blocked';
  counts: Record<string, number>;   // 과제별 채점 수치 (docs/eval/tasks.md 채점 절의 이름 그대로). blocked 면 {}
  latencyMs: number | null;         // blocked 면 null
  usage: Usage | null; timings: Timings | null;
  error: string | null;             // request_failed·format_error·blocked 의 사유
  rawContent: string | null;        // 응답 원문, 20000자에서 자름
}
```

## 지표

모델별로 계산한다. "실행 사례" = `blocked` 가 아닌 사례. 분모가 0 이면 값은 `null` (보고서에 `-`). `blocked` 사례는 어떤 지표에도 넣지 않는다. `format_error`·`request_failed` 사례의 `counts` 는 `docs/eval/tasks.md` **실패 사례의 점수** 대로 채운 값이다.

| 지표 | 계산 |
|---|---|
| 사례 정확도 (과제별) | `correct` 수 / 실행 사례 수 |
| 형식 오류율 (모델 전체) | `format_error` 수 / 실행 사례 수 |
| 미검증 인용 비율 (모델 전체) | Σ`unverified` / Σ`quoted` |
| 지연 중앙값(초) (모델 전체) | outcome 이 `correct`·`wrong`·`format_error` 인 사례의 `latencyMs` 중앙값 / 1000. 개수가 짝수면 가운데 둘의 평균 |
| 생성 tok/s, 입력 tok/s (모델 전체) | `timings` 가 있는 사례의 `predictedPerSecond`, `promptPerSecond` 산술 평균 |
| 정밀도 (`ads_own_pubid`) | Σ`tp` / (Σ`tp` + Σ`fp`) |
| 재현율 (`ads_own_pubid`) | Σ`tp` / (Σ`tp` + Σ`fn`) |
| 기록 정확도 (`whois_pre_privacy`) | Σ`recordsCorrect` / Σ`records` |
| 등록자 필드 정확도 (`whois_pre_privacy`) | Σ`fieldsCorrect` / Σ`fields` |
| 항목 정확도 (`privacy_classify`) | Σ`itemsCorrect` / Σ`items` |
| 거짓 운영자 비율 (`privacy_classify`) | Σ`falseOperator` / Σ`nonOperator` |
| 고객 번호 재현율 (`privacy_classify`) | Σ`customerHit` / Σ`customer` |
| 문서 정확도 (`parking_classify`) | Σ`docsCorrect` / Σ`docs` |
| 거짓 운영 판정 비율 (`parking_classify`) | Σ`falseTarget` / Σ`nonTarget` |

## 통과 기준

모델마다 판정한다. 값이 `null` 이면 그 기준은 `자료 부족` 이고 통과가 아니다. 모든 기준이 `통과` 여야 모델의 **종합**이 `통과` 다.

| 기준 | 지표 | 조건 |
|---|---|---|
| 사례 수 | 과제별 실행 사례 수 (네 과제 각각) | ≥ 10 |
| 형식 | 형식 오류율 | ≤ 0.05 |
| 인용 | 미검증 인용 비율 | ≤ 0.02 |
| ads 정확도 | `ads_own_pubid` 사례 정확도 | ≥ 0.80 |
| ads 정밀도 | `ads_own_pubid` 정밀도 | ≥ 0.90 |
| whois 기록 | `whois_pre_privacy` 기록 정확도 | ≥ 0.90 |
| whois 등록자 | `whois_pre_privacy` 등록자 필드 정확도 | ≥ 0.80 |
| 대행 항목 | `privacy_classify` 항목 정확도 | ≥ 0.85 |
| 대행 거짓 운영자 | `privacy_classify` 거짓 운영자 비율 | ≤ 0.05 |
| 대행 고객 번호 | `privacy_classify` 고객 번호 재현율 | ≥ 0.80 |
| 파킹 문서 | `parking_classify` 문서 정확도 | ≥ 0.85 |
| 파킹 거짓 운영 | `parking_classify` 거짓 운영 판정 비율 | ≤ 0.05 |
| 속도 | 지연 중앙값(초) | ≤ 300 |

"사례 수" 기준은 과제 네 개를 각각 판정해 보고서에 네 줄로 쓴다 (기준 이름 `사례 수 (ads_own_pubid)` 등). 통과한 모델이 여럿이면 지연 중앙값이 가장 작은 모델을 phase 1 기본 읽기 모델로 삼는 것을 기본안으로 한다. 이 선택은 사람이 보고서를 보고 하며 보고서에 자동으로 쓰지 않는다. 수치는 사용자가 바꿀 수 있고, 바꾸면 이 표를 고친다.

## CLI

진입점 `src/eval/cli.ts` → 빌드 후 `dist/eval/cli.js`. `npm run eval -- <명령> ...`.

```
npm run eval -- validate --cases <폴더>
npm run eval -- run --cases <폴더> --models <파일> [--model <id>]... [--task <task>] [--out <폴더>]
```

- `--model` 은 여러 번 줄 수 있다. 없으면 설정 파일의 모든 모델.
- `--task` 가 있으면 그 과제 사례만.
- 알 수 없는 명령·옵션, 필수 옵션 누락, 값 없는 옵션은 사용법 오류.

사용법 문구 (한 줄):

```text
사용법: npm run eval -- validate --cases <폴더> | run --cases <폴더> --models <파일> [--model <id>] [--task <task>] [--out <폴더>]
```

출력 문구 (위에서부터 먼저 맞는 하나. `N`·`M`·`i`·`T`·`<...>` 는 값으로 바꾼다. `<초>` 는 `latencyMs / 1000` 의 `toFixed(1)`):

| 상황 | 출력 | 스트림 | 종료 코드 |
|---|---|---|---|
| 사용법 오류 | 위 사용법 문구 | stderr | 2 |
| `--cases` 폴더가 없음 (두 명령 공통) | `사례 폴더가 없다: <폴더>` | stderr | 1 |
| `validate`: 파일마다 오류 | `오류 <파일 상대 경로>: <메시지>` (한 파일에 오류가 여럿이면 줄 여럿) | stderr | — |
| `validate`: 오류 있음 (마지막 줄) | `사례 N건 중 M건 오류` (N = 읽은 json 파일 수) | stderr | 1 |
| `validate`: 오류 없음 | `사례 N건 확인: 문제 없음` | stdout | 0 |
| `run`: 사례 폴더 오류 | `validate` 와 같은 오류 줄들 + `사례 N건 중 M건 오류` 후 실행하지 않음 | stderr | 1 |
| `run`: 모델 설정 파일을 읽을 수 없음 | `모델 설정 오류: 파일을 읽을 수 없다: <파일>` | stderr | 1 |
| `run`: 모델 설정 파일이 JSON 이 아님 | `모델 설정 오류: JSON 형식 오류` | stderr | 1 |
| `run`: 모델 설정 내용 오류 (`parseModelsFile` 이 `ModelConfigError`) | `모델 설정 오류: <ModelConfigError 메시지>` | stderr | 1 |
| `run`: `--model` id 가 설정에 없음 | `모델 설정 오류: 없는 모델 <id>` | stderr | 1 |
| `run`: 출력 폴더 `<out>/<실행 ID>` 가 이미 있음 | `출력 폴더가 이미 있다: <경로>` | stderr | 1 |
| `run`: 시작 | `실행 <실행 ID>: 모델 N개 × 사례 M건` | stdout | — |
| `run`: 사례 하나 끝 | `[i/T] <모델 id> <task> <사례 id> <CLI 표시> <초>초` (`blocked` 는 `<초>초` 없이 끝) | stdout | — |
| `run`: 끝 | `결과: <results.jsonl 경로>` 다음 줄 `보고서: <report.md 경로>` | stdout | 0 |

`[i/T]` 의 T = 모델 수 × 사례 수. 사례 오답·형식 오류·요청 실패가 있어도 종료 코드는 0 이다.

## 보고서 (`report.md`)

형식 그대로 쓴다. 줄은 `\n` 으로 잇고 파일은 줄바꿈 하나로 끝난다. 비율은 `toFixed(3)`, 초·tok/s 는 `toFixed(1)`, `null` 은 `-`. 표 칸에 넣는 문자열은 `|` 를 `\|` 로, 줄바꿈(`\r\n`, `\n`, `\r`)을 공백 하나로 바꾼다. 표의 행 순서: 모델은 설정 파일 순서, 과제는 `ads_own_pubid`, `whois_pre_privacy`, `privacy_classify`, `parking_classify` 순서, 기준은 **통과 기준** 표 순서.

```markdown
# 로컬 LLM 판단 평가 보고서

- 실행: <실행 ID>
- 사례 폴더: <폴더>
- 모델: <id>, <id>

## 요약

| 모델 | 과제 | 실행 | 정답 | 사례 정확도 | 형식 오류 | 요청 실패 | 전송 차단 |
|---|---|---|---|---|---|---|---|
(모델 × 과제마다 한 줄. 사례가 0건인 과제는 줄을 쓰지 않는다)

## 속도

| 모델 | 지연 중앙값(초) | 생성 tok/s | 입력 tok/s |
|---|---|---|---|

## 과제별 지표

### ads_own_pubid

| 모델 | 정밀도 | 재현율 |
|---|---|---|

### whois_pre_privacy

| 모델 | 기록 정확도 | 등록자 필드 정확도 |
|---|---|---|

### privacy_classify

| 모델 | 항목 정확도 | 거짓 운영자 비율 | 고객 번호 재현율 |
|---|---|---|---|

### parking_classify

| 모델 | 문서 정확도 | 거짓 운영 판정 비율 |
|---|---|---|

## 통과 기준

| 모델 | 기준 | 값 | 조건 | 판정 |
|---|---|---|---|---|
(모델마다 기준 줄들 다음에 `| <모델> | 종합 | - | - | 통과 |` 또는 `미달`)

## 오답 사례

| 모델 | 과제 | 사례 | 결과 | 사유 |
|---|---|---|---|---|
(outcome 이 correct 가 아닌 사례만. 사유 = error, 없으면 -. 없으면 표 대신 `없음`)
```

- 판정 칸: `통과`, `미달`, `자료 부족`.
- 조건 칸: `≥ 0.80` 처럼 통과 기준 표의 조건 그대로.
- 값 칸: 사례 수는 정수, 속도는 `toFixed(1)`, 나머지 비율은 `toFixed(3)`.
