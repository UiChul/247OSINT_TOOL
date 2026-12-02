# 프로젝트: osint-project2 — 피봇 중심 운영자 단서 조사 시스템

불법 복제 사이트 목록에서 공개 단서를 모아 **전역 피봇 그래프**로 쌓고, 로컬 LLM이 24시간 공개 자료를 읽으며 운영 주체 후보 쪽으로 좁혀 가는 시스템. 기획은 `docs/PRD.md`, 구조는 `docs/ARCHITECTURE.md`, 결정은 `docs/ADR.md`, 단계 계획은 `docs/ROADMAP.md`.

지금 단계는 phase 0(기반 + 로컬 LLM 판단 평가)이다. 평가 결과가 `docs/eval/run.md` **통과 기준**을 넘거나 사용자가 결정하기 전에는 수집 루프(phase 1 이후)를 구현하지 않는다.

## 기술 스택
- Node.js 24 + TypeScript (strict, `noUncheckedIndexedAccess`), ESM (`"type": "module"`, `module`/`moduleResolution` = `NodeNext`)
- 저장소: Node 내장 `node:sqlite` (네이티브 모듈 없음)
- 검증: `zod` 4
- 테스트: Vitest, 린트: ESLint + typescript-eslint

## 역할 분담 (파이프라인)
- Claude: 설계(`docs/*`, `phases/*/step*.md`)만 한다. 제품 코드를 직접 구현하지 않고, 코드 리뷰도 하지 않는다.
- Codex: 각 step 구현. 하네스 없이 사용자가 Codex 세션을 직접 열어 step 을 하나씩 맡긴다. Codex 는 아래 **Codex 작업 규칙** 을 스스로 지킨다.
- 리뷰: phase 가 끝나면 `feat-<phase>` 를 GitHub 에 올려 PR 을 열고, GitHub 의 코드 리뷰 기능으로 검토한다. 고쳐야 할 지적은 Claude 가 수정 step 으로 설계하고 Codex 가 구현한다. GitHub push·PR 과 main 머지는 사용자가 하거나 승인할 때만 한다.

## 아키텍처 규칙
- CRITICAL: `src/core/` 는 순수 로직이다. `node:fs`, `node:sqlite`, `fetch`, `Date.now`, `new Date()`(인자 없음), `Math.random`, `process.env` 를 쓰지 않는다. 허용되는 Node 모듈은 `node:crypto`(`createHash` 만)와 `node:url`(`domainToASCII` 만)과 `node:net`(`isIP` 만)이다. `src/core/` 는 다른 `src/*` 폴더를 import 하지 않는다.
- CRITICAL: SQLite 와 근거 파일 입출력은 `src/store/` 에서만 한다. 다른 모듈은 `Store` 인터페이스로만 저장소를 쓴다.
- CRITICAL: 네트워크 호출은 `src/llm/` 에서만, 주입받은 `fetch` 로만 한다. 테스트는 가짜 `fetch` 를 쓰고 실제 네트워크를 쓰지 않는다.
- CRITICAL: 시각과 ID 는 주입한다 (`now: () => Date`, `newId: (prefix) => string`). 같은 입력 + 같은 주입값 = 같은 결과.
- CRITICAL: 원문에 없는 인용으로 연결(assertion)을 저장하지 않는다. 인용 검증 규칙은 `docs/pivot-model.md` **인용 검증**.
- CRITICAL: 로컬이 아닌 LLM 엔드포인트로는 모델 설정에 `allowRemote: true` 가 있을 때만 요청을 보낸다. `eval/private/` 케이스는 로컬 엔드포인트에만 보낸다 (`docs/llm.md` **원격 전송 차단**).
- CRITICAL: API 키는 코드·설정 파일에 넣지 않는다. 모델 설정의 `apiKeyEnv` 가 가리키는 환경 변수에서만 읽는다.
- CRITICAL: `eval/private/`, `eval/results/`, `data/` 는 git 에서 제외되며 실제 조사 값이 들어 있다. 테스트·픽스처·문서에 이 폴더의 값을 복사하지 않는다. 테스트는 이 폴더를 읽지 않는다. 픽스처는 가상 값(`*.example` 도메인, `pub-0000000000000001` 같은 ID)만 쓴다.
- 의존 방향: `eval/ → llm/, store/, gate/, core/`, `gate/ → store/, core/`, `store/ → core/`, `llm/ → core/`. 역방향 import 금지.
- 수치(임계값, 한도, 기본값)와 고정 문구(프롬프트, CLI 출력, 보고서 머리글)는 `docs/` 의 표·코드 블록을 글자 그대로 따른다.
- 사용자에게 보이는 문구(CLI 출력, 보고서)는 한국어, LLM 프롬프트는 `docs/eval/tasks.md` 에 적힌 영어 원문, 코드 식별자는 영어.
- import 경로는 `.js` 확장자를 붙인다 (NodeNext 규칙).

## 개발 프로세스
- CRITICAL: 테스트를 먼저 작성하고, 통과하는 구현을 작성한다 (TDD). 테스트 파일은 대상 옆에 `*.test.ts` 로 둔다.
- CRITICAL: 새 npm 패키지를 설치하지 않는다. 필요한 의존성은 이미 설치돼 있다 (`docs/SETUP.md` **package.json**).
- CRITICAL: step 파일(`phases/*/step*.md`)에는 `## 허용 경로` 절이 필수다. Codex 는 허용 경로 밖 파일과 보호 경로를 고치지 않고, 이름으로 허용하지 않은 기존 테스트를 고치지 않으며, 테스트 파일 수·테스트 수를 줄이지 않는다 (**Codex 작업 규칙**).
- 커밋 메시지는 conventional commits (feat:, fix:, docs:, refactor:, chore:, test:).
- 이 파일(`AGENTS.md`)이 규칙 원본이다. `CLAUDE.md` 는 `@AGENTS.md` 가져오기만 한다. 둘 다 보호 경로다.

## Codex 작업 규칙
하네스가 없으므로 아래 검사를 Codex 가 스스로 한다. 사용자가 세션마다 step 하나를 맡긴다.
- 브랜치: `feat-<phase>` (예: `feat-0-foundation`). 없으면 `main` 에서 만든다. `main` 에 직접 커밋하지 않는다.
- 시작 전에 `git status` 로 작업 트리가 깨끗한지 본다. 깨끗하지 않으면 멈추고 사용자에게 알린다.
- 한 세션에 step 하나. 사용자가 step 을 지정하지 않으면 `phases/<phase>/index.json` 에서 `status` 가 `pending` 인 첫 step 을 한다.
- step 파일의 **읽어야 할 파일** 에 적힌 문서·절을 먼저 읽는다. 문서와 step 이 어긋나거나 빈칸이 있으면 추측해서 채우지 말고 멈추고 사용자에게 묻는다.
- 그 step 의 `## 허용 경로` 에 있는 파일만 만들거나 고친다. `/` 로 끝나는 경로는 그 폴더 아래 전부다.
- 보호 경로는 어떤 step 에서도 고치지 않는다: `docs/`, `phases/` (그 step 의 `status` 만 예외), `AGENTS.md`, `CLAUDE.md`, `package.json`, `package-lock.json`, `tsconfig.json`, `tsconfig.build.json`, `eslint.config.js`, `vitest.config.ts`, `.gitignore`, `.gitattributes`, `eval/models.json`, `eval/private/`, `eval/results/`, `data/`.
- 기존 테스트 파일은 허용 경로에 이름으로 적힌 것만 고친다. 테스트 파일 수와 테스트 수를 줄이지 않고, 테스트를 `skip`·`only`·`todo` 로 바꾸지 않는다.
- 끝내기 전에 `npm run lint && npm run build && npm test` 가 모두 통과해야 한다. 통과하지 못하면 커밋하지 않고 무엇이 막혔는지 보고한다.
- 통과하면 `phases/<phase>/index.json` 에서 그 step 의 `status` 를 `completed` 로 바꾸고, 코드와 함께 커밋 하나로 남긴다 (예: `feat(0-foundation): step 0 core-model`). 샌드박스 때문에 브랜치를 만들거나 커밋할 수 없으면 명령과 커밋 메시지를 사용자에게 알려 준다. push 하지 않는다.
- 끝나면 요약한다: 만든·고친 파일, `npm test` 의 테스트 파일 수·테스트 수, step 이 요약에 적으라고 한 항목.

## 명령어
```
npm run lint      # ESLint
npm run build     # 타입 체크 + dist/ 빌드
npm test          # Vitest
npm run eval -- validate --cases eval/fixtures
npm run eval -- run --cases eval/private --models eval/models.json
```
