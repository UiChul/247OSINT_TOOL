# LLM 워크스테이션 테스트

llama-server + Qwen3-Coder-30B-A3B 가 있는 LLM 워크스테이션에서 `main` 을 받아 확인하는 순서다 (`docs/ADR.md` ADR-012). 명령은 Windows PowerShell 기준이고 모두 저장소 루트에서 실행한다.

| 단계 | 확인하는 것 | 필요한 것 |
|---|---|---|
| 1. 소스 받기 | 최신 `main` | git, GitHub 로그인 |
| 2. 설치·단위 테스트 | 이 PC 에서 코드가 설계 PC 와 같게 도는지 | Node.js 24, npm 레지스트리 접속 |
| 3. llama-server 확인 | 로컬 서버가 응답하는지 | llama-server, 모델 파일 |
| 4. 시험 평가 (가상 사례) | 모델 연결, JSON 형식, 속도 | 1–3 |
| 5. 실제 평가 | 통과 기준 판정 | `eval/private/` 사례 |

4단계까지는 지금 바로 할 수 있다. 5단계는 실제 평가 사례를 준비한 뒤에 한다.

## 1. 소스 받기

처음:

```powershell
git clone https://github.com/UiChul/247OSINT_TOOL.git osint_project2
cd osint_project2
```

비공개 저장소라서 처음에는 브라우저 GitHub 로그인 창이 뜬다 (Git Credential Manager).

이미 받아 둔 경우:

```powershell
git switch main
git pull
```

`git status` 가 깨끗해야 한다. 이 PC 에서 고친 파일이 있으면 `git restore <파일>` 로 되돌린 뒤 받는다.

## 2. 설치·단위 테스트

```powershell
node -v          # v24.x 여야 한다 (node:sqlite 를 쓴다)
npm ci
npm run build
npm test
```

- `npm test` 마지막에 `Test Files  27 passed (27)`, `Tests  325 passed (325)` 가 나와야 한다 (2026-12-02 기준. 설계 PC 와 같은 수).
- 테스트는 네트워크와 llama-server 를 쓰지 않는다. 여기서 실패하면 3단계로 가지 않는다.

## 3. llama-server 확인

서버는 이 PC 안에서만 쓰므로 `127.0.0.1` 에만 연다 (`docs/llm.md` **로컬 서버 준비 (사람 작업)**).

```powershell
llama-server.exe -m <모델.gguf> --host 127.0.0.1 --port 8080 -c 32768 -t 28 -np 1 --jinja
```

- 이미 띄워 둔 서버가 다른 주소·포트면 이 명령으로 다시 띄운다. `eval/models.json` 은 `http://127.0.0.1:8080/v1` 을 가리킨다.
- `-c` 가 32768 보다 작으면 긴 사례가 `HTTP 400` 으로 `요청 실패` 가 될 수 있다.

다른 PowerShell 창에서 확인한다 (PowerShell 의 `curl` 은 다른 명령이므로 `curl.exe`):

```powershell
curl.exe http://127.0.0.1:8080/health
```

`{"status":"ok"}` 가 나오면 된다. 모델을 읽는 동안은 503 이 나오니 잠시 기다린다.

## 4. 시험 평가 (가상 사례)

git 에 든 가상 사례(`eval/fixtures/`, 9건)로 모델 연결과 응답 형식을 본다. 실제 조사 값이 없으므로 결과 파일을 어디로 옮겨도 된다.

```powershell
npm run eval -- validate --cases eval/fixtures
npm run eval -- run --cases eval/fixtures --models eval/models.json
```

기대 출력:

```text
사례 9건 확인: 문제 없음
실행 20261202-081530: 모델 1개 × 사례 9건
[1/9] qwen3-coder-30b-a3b ads_own_pubid ads-html-own 정답 12.3초
[2/9] qwen3-coder-30b-a3b ads_own_pubid ads-two-own 정답 10.8초
...
[9/9] qwen3-coder-30b-a3b whois_pre_privacy whois-public-before-proxy 오답 40.1초
결과: eval\results\20261202-081530\results.jsonl
보고서: eval\results\20261202-081530\report.md
```

- 실행 ID 는 시작 시각(UTC, `YYYYMMDD-HHMMSS`)이라 한국 시각보다 9시간 이르다. 결과와 초는 예시다.
- 사례는 사례 id 순서로 하나씩 돈다. 결과는 `정답`, `오답`, `형식 오류`, `요청 실패` 중 하나다.
- 보고서의 **통과 기준** 은 `자료 부족` 이 정상이다 (과제마다 10건이 안 된다). 이 단계는 판정이 아니라 동작 확인이다.
- 봐야 할 것 (`report.md`):
  - `요청 실패` 가 없어야 한다. 사유는 콘솔에 나오지 않고 **오답 사례** 표의 사유 칸에 `<종류>: <메시지>` 로 나온다. 아래 **문제 해결**.
  - `형식 오류` 가 많으면 같은 표의 사유를 본다. 모델이 정해진 JSON 을 지키지 못한다는 뜻이다.
  - **속도** 표의 지연 중앙값(초)과 생성 tok/s 를 기록해 둔다. 실제 평가 시간 추정에 쓴다.

결과를 설계 PC 로 보내고 싶으면 `eval\results\<실행 ID>\` 폴더를 통째로 옮겨도 된다 (가상 값뿐).

## 5. 실제 평가

### 사례 넣기

1. 실제 사례 파일을 git 밖으로 옮긴다 (사내 공유 폴더, 이동식 저장장치). GitHub 에 올리지 않는다.
2. 저장소의 `eval\private\<task>\<id>.json` 에 둔다. `<task>` 는 `ads_own_pubid`, `whois_pre_privacy`, `privacy_classify`, `parking_classify`. 형식은 `docs/eval/cases.md`.
3. `git status` 에 `eval/private` 가 보이지 않아야 한다 (git 제외 폴더).

### 실행

```powershell
npm run eval -- validate --cases eval/private
npm run eval -- run --cases eval/private --models eval/models.json
```

- `validate` 가 `사례 N건 확인: 문제 없음` 이 아니면 `run` 도 실행되지 않는다. 오류 줄의 파일을 고친다.
- 한 과제만: `--task ads_own_pubid` 를 붙인다.
- 사례를 하나씩 차례로 돌린다. 사례 수 × 4단계 지연 중앙값 정도 걸린다. 시간 초과는 사례 하나에 최대 10분이다.
- 중간에 멈춰도 끝난 사례는 `results.jsonl` 에 남는다. 이어서 돌리는 기능은 없고, 다시 실행하면 새 실행 ID 로 처음부터 돈다.

### 결과 가져오기

- 결과는 `eval\results\<실행 ID>\` 에 남는다 (git 제외).
- 설계 PC 로는 `report.md` 만 옮긴다. `results.jsonl` 에는 실제 값이 든 응답 원문이 있으므로 이 PC 밖으로 내보내지 않는다.
- 판정은 `report.md` 의 **통과 기준** 표, 기준은 `docs/eval/run.md` **통과 기준**.

## 문제 해결

| 증상 | 원인과 조치 |
|---|---|
| `npm ci` 실패 | Node 24 가 아니거나 npm 레지스트리에 접속하지 못한다 |
| `npm test` 에서 `node:sqlite` 관련 오류 | Node 버전이 낮다. Node 24 를 설치한다 |
| 사유 `network: 네트워크 오류: ...` | llama-server 가 꺼져 있거나 주소·포트가 다르다 (2초·8초 뒤 두 번 더 시도한 뒤 실패). 3단계를 다시 한다 |
| 사유 `timeout: 시간 초과: 600000ms` | 한 요청이 10분을 넘었다 (다시 시도하지 않는다). 서버 창에 다른 요청이 몰려 있지 않은지, `-t 28` 인지 본다 |
| 사유 `http: HTTP 400` | 대개 맥락 길이 초과다. `-c 32768` 로 다시 띄운다 |
| 사유 `http: HTTP 503` 등 5xx | 서버가 아직 모델을 읽는 중이거나 과부하다. `/health` 가 ok 인 뒤 다시 실행한다 |
| 사유 `bad_response: 응답 형식 오류: ...` | 서버가 OpenAI 호환 응답을 주지 않았다. `llama-server` 를 최신 빌드로 바꾼다 |
| `전송 차단` | 실제 사례를 로컬이 아닌 모델(`allowRemote: true`)로 보내려 했다. 실제 사례는 `127.0.0.1`·`localhost`·`[::1]` 서버로만 간다 (`docs/llm.md` **원격 전송 차단**) |
| `모델 설정 오류: ...` | `eval/models.json` 이 바뀌었거나 `--model` 의 id 가 없다. `git restore eval/models.json` |
| `오류 <파일>: ...` + `사례 N건 중 M건 오류` | 사례 파일 형식이 틀렸다. 그 파일을 `docs/eval/cases.md` 대로 고친다 |
| `사례 폴더가 없다: eval/private` | 5단계 사례를 아직 넣지 않았다 |
| `출력 폴더가 이미 있다: ...` | 같은 초에 두 번 실행했다. 몇 초 뒤 다시 실행한다 |

설정을 바꿔 시험해야 하면 (`timeoutMs`, `maxTokens` 등, `docs/llm.md` **모델 설정**) 저장소의 `eval/models.json` 을 고치지 말고 저장소 밖에 복사해 고친 뒤 `--models <그 파일>` 로 준다. 그래야 다음 `git pull` 이 막히지 않는다.
