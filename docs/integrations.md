# 외부 연동 (phase 1~5 설계 기준)

phase 0 에서는 구현하지 않는다. 외부 프로그램·서비스를 어떻게 붙이고 어떤 방식으로 돌리는지에 대한 기준이다. 각 phase 시작 전에 수치·형식을 표로 보강한다.

## 1. 실행 형태

| 모드 | 누가 움직이나 | 브라우저 | 언제 |
|---|---|---|---|
| 무인 (24/7) | osint-core runner | 격리된 headless Chromium (Playwright). 사람 Chrome 을 쓰지 않는다 | 기본 |
| 위임 | 사람 | 전용 Chrome 프로필 (일상 프로필과 분리) | 로그인·CAPTCHA·사람 판단이 필요한 작업이 대기열에 올라왔을 때 |
| 대화형 | 담당자 + 대화형 에이전트(Codex 등) | 사람 Chrome 에 CDP 로 연결 (브라우저 MCP) | 담당자가 직접 조사할 때 |

- 대화형 에이전트는 MCP 게이트웨이를 통해서만 도구를 쓴다. 게이트웨이는 관문(`docs/gate.md`)과 같은 규칙을 적용하고, 모든 호출을 이벤트로 남긴다.
- 브라우저에서 본 페이지는 `capture_page` 도구로 원문(HTML·스크린샷·URL·시각)을 근거로 저장해야 인용할 수 있다. 캡처하지 않은 페이지는 인용할 수 없다.

## 2. 외부 프로그램

| 프로그램 | 역할 | 연결 | phase |
|---|---|---|---|
| llama.cpp `llama-server` | 로컬 LLM | `http://127.0.0.1:8080/v1` (OpenAI 호환) | 0 |
| OpenAI API | 드문 판단 | HTTPS, `allowRemote: true`, `apiKeyEnv` | 3 (미결) |
| Playwright + Chromium | 무인 렌더링·JS 실행 | 격리 환경 안에서 실행, 송신 경로 경유 | 4 (단순 HTTP 는 phase 1) |
| Chrome (전용 프로필) | 위임·대화형 | `--remote-debugging-port` 를 127.0.0.1 에만, 전용 `--user-data-dir` | 4 |
| 브라우저 MCP | 대화형 에이전트의 Chrome 조작 | MCP 게이트웨이 뒤에 둔다 | 4 |
| 격리 수단 | 신뢰할 수 없는 페이지·스크립트 실행 | Docker(WSL2) / WSL2 / Hyper-V (미결) | 1 |

## 3. 데이터 출처

| 출처 | 얻는 것 | 비용 | 접근 | phase |
|---|---|---|---|---|
| 대상 사이트 직접 요청 | HTML, JS, ads.txt, robots.txt, favicon, 헤더 | 무료 | HTTP (headless 는 필요할 때만) | 1 |
| Wayback CDX / `id_` 사본 | 과거 페이지·ads.txt·JS | 무료 (요청 간격 지킴) | HTTP | 1 |
| crt.sh | 인증서·SAN 이름 | 무료 | HTTP | 1 |
| DNS (DoH) | A/AAAA/NS/MX/TXT | 무료 | HTTP | 1 |
| DomainTools | WHOIS 이력·Iris | 유료 (WHOIS History 는 기록 건당) | API + 관문 | 2 |
| Shodan | 호스트·서비스·favicon 해시 | 유료 (조회 크레딧) | API + 관문 | 2 |
| 공개 코드·커뮤니티 | 운영자 흔적 | 무료 | HTTP / 위임 | 3~4 |

방법 카탈로그(입력 유형 → 출력 유형, 예: `domain → ip` DNS, `domain → cert_sha256` crt.sh, `cert_sha256 → domain` crt.sh, `adsense_pub → domain` 역조회)는 phase 1 에서 표로 정한다.

## 4. 로그인 서비스

| 유형 | 상황 | 처리 |
|---|---|---|
| A | 공식 API 가 있다 | API 키로 관문을 거쳐 호출 |
| B | 로그인 없이 공개된 웹 | HTTP 또는 headless 로 무인 수집 |
| C | 로그인이 필요하고 API 가 없다 | 사람 위임 대기열. 사람이 전용 프로필에서 열고 `capture_page` |
| D | CAPTCHA | 자동 해제 금지. 사람 위임 |
| E | 개인 계정으로만 쓸 수 있는 API | 약관·법적 검토 전에는 쓰지 않음 (미결) |

## 5. 송신과 비밀값

- 외부 요청은 모두 정해진 송신 경로(미결: 회선·프록시·VPN)로만 나간다.
- API 키는 osint-core 프로세스의 환경 변수에만 있다. 브라우저·LLM 프롬프트·근거 파일·로그에 넣지 않는다.
- 대상 사이트에 요청할 때 계정 로그인, 양식 제출, 결제, 회원 가입을 하지 않는다.
