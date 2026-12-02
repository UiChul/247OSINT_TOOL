# SETUP — 스캐폴드와 Codex 실행

Codex 는 기본 샌드박스에서 네트워크가 없어 `npm install` 을 못 한다. 그래서 아래 스캐폴드를 **Codex 구현 전에** 사람(또는 사람이 맡긴 Claude)이 만든다. 스캐폴드 파일은 모두 보호 경로(AGENTS.md **Codex 작업 규칙**)이며 Codex 가 고치지 않는다.

## 확인된 도구 (2026-12-02)

| 도구 | 버전 |
|---|---|
| Node.js | v24.22.0 |
| npm | 12.2.1 |
| Python | 3.13.3 |
| git | 2.54.0.windows.1 |
| Codex CLI | 설치됨 (`codex`) |

## 순서

1. `git init` (기본 브랜치 `main`), 원격 `origin` = `https://github.com/UiChul/247OSINT_TOOL.git` (원격의 첫 커밋 위에 쌓는다). 2026-12-02 완료.
2. 아래 **package.json** 의 의존성 설치 → `package-lock.json` 생성.
3. 설정 파일 작성: `tsconfig.json`, `tsconfig.build.json`, `eslint.config.js`, `vitest.config.ts`, `.gitignore`, `.gitattributes`, `eval/models.json`.
4. 도구 확인용 파일 작성: `src/version.ts`, `src/store/toolchain.test.ts` (아래 **도구 확인**).
5. `npm run lint && npm run build && npm test` 통과 확인. **ESLint 규칙** 이 실제로 위반을 잡는지 임시 파일로 확인한 뒤 지운다.
6. 첫 커밋: `chore: scaffold project` → 설계 문서 커밋: `docs(0-foundation): design phase 0-foundation`. push 는 사용자가 한다 (`git push -u origin main`).
7. 아래 **Codex 로 구현** 대로 step 을 하나씩 맡긴다.
8. phase 0 이 끝나면 아래 **LLM 워크스테이션에서 평가** 대로 옮겨 실제 평가를 돌린다.

## package.json

```json
{
  "name": "osint-project2",
  "private": true,
  "type": "module",
  "engines": { "node": ">=24" },
  "scripts": {
    "lint": "eslint .",
    "build": "tsc -p tsconfig.json && tsc -p tsconfig.build.json",
    "test": "vitest run",
    "eval": "node dist/eval/cli.js"
  }
}
```

| 구분 | 패키지 |
|---|---|
| dependencies | `zod` (4.x) |
| devDependencies | `typescript`, `@types/node` (24.x), `vitest`, `eslint`, `@eslint/js`, `typescript-eslint`, `globals` |

- 버전은 스캐폴드 때 설치한 안정판이며 `package-lock.json` 이 기준이다.
- 이 밖의 패키지를 추가하지 않는다. 필요하면 설계(docs)를 먼저 바꾸고 사람이 설치한다.
- `npm run eval` 은 빌드된 `dist/` 를 실행한다. 먼저 `npm run build`.

## tsconfig

`tsconfig.json` (타입 검사 전용, 테스트 포함):

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "lib": ["ES2024"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "types": ["node"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": false,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src/**/*.ts", "vitest.config.ts"]
}
```

`tsconfig.build.json` (출력용, 테스트 제외):

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "noEmit": false, "outDir": "dist", "rootDir": "src", "sourceMap": true },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
```

## ESLint 규칙

`eslint.config.js` (flat config): `@eslint/js` recommended + `typescript-eslint` recommended, `dist/`·`node_modules/`·`eval/private/`·`eval/results/`·`data/` 무시. 그리고 아키텍처 규칙(AGENTS.md)을 아래처럼 강제한다.

| 대상 파일 | 금지 | 방법 |
|---|---|---|
| `src/core/**` | `node:crypto` 의 `createHash` 이외, `node:url` 의 `domainToASCII` 이외, `node:net` 의 `isIP` 이외, 그 밖의 모든 `node:*`·Node 내장 모듈 | `no-restricted-imports` |
| `src/core/**` | 다른 `src/*` 폴더 import (`../store/`, `../llm/`, `../gate/`, `../eval/`) | `no-restricted-imports` |
| `src/core/**` | `fetch`, `process` 전역 | `no-restricted-globals` |
| `src/core/**` | `Date.now`, `Math.random` | `no-restricted-properties` |
| `src/core/**` | 인자 없는 `new Date()` | `no-restricted-syntax` (`NewExpression[callee.name='Date'][arguments.length=0]`) |
| `src/**` 중 `src/store/**` 밖 | `node:sqlite` | `no-restricted-imports` |
| `src/llm/**`, `src/gate/**` | `node:fs`, `node:fs/promises` | `no-restricted-imports` |
| `src/store/**` | `../llm/`, `../gate/`, `../eval/` | `no-restricted-imports` |
| `src/llm/**` | `../store/`, `../gate/`, `../eval/` | `no-restricted-imports` |
| `src/gate/**` | `../llm/`, `../eval/` | `no-restricted-imports` |
| `src/**` 중 `src/llm/**`, `src/eval/cli.ts` 밖 | `fetch` 전역 | `no-restricted-globals` |

## vitest.config.ts

```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', 'eval/private/**', 'eval/results/**', 'data/**'],
  },
});
```

## .gitignore / .gitattributes

```gitignore
node_modules/
dist/
data/
eval/private/
eval/results/
*.log
.env
.env.*
# 실제 조사 내용이 든 설계 전 메모 (사람용, 커밋하지 않는다)
/OSINT_SYSTEM_OVERVIEW_*.md
```

```gitattributes
* text=auto eol=lf
```

## 도구 확인

- `src/version.ts`: `export const APP_NAME = 'osint-project2';` (빌드 입력이 0개가 되지 않게 하는 자리 파일).
- `src/store/toolchain.test.ts`: `node:sqlite` 의 `DatabaseSync(':memory:')` 로 표를 만들고 읽는 테스트 1개, `zod` 스키마 파싱 테스트 1개. Vitest 가 `node:sqlite` 를 불러올 수 있는지 Codex 구현 전에 확인한다.

## Codex 로 구현

하네스 없이 사용자가 Codex 세션을 직접 연다 (`docs/ADR.md` ADR-011). Codex 는 저장소 루트의 `AGENTS.md` 를 스스로 읽고, 거기 **Codex 작업 규칙** 을 따른다.

1. 처음 한 번: `git switch -c feat-0-foundation` (Codex 가 만들어도 된다).
2. 저장소 루트에서 `codex -m gpt-6.2-astra` 로 세션을 연다. 한 세션에 step 하나.
3. 아래 문장을 붙여 넣는다. 특정 step 을 시키려면 "pending 인 첫 step" 을 "step N" 으로 바꾼다.

```text
AGENTS.md 의 Codex 작업 규칙을 따라라. phases/0-foundation/index.json 에서 status 가 pending 인 첫 step 의 step 파일을 읽고, 그 파일의 "읽어야 할 파일" 에 적힌 문서와 절을 먼저 읽은 뒤 그 step 만 구현해라. 테스트를 먼저 쓰고, 허용 경로 밖은 고치지 마라. 문서와 step 이 어긋나거나 빈칸이 있으면 추측하지 말고 멈추고 물어봐라. npm run lint && npm run build && npm test 가 모두 통과하면 index.json 에서 그 step 의 status 를 completed 로 바꾸고 커밋해라. push 는 하지 마라.
```

4. 끝나면 사람이 확인한다 (하네스가 하던 검사).
   - `git show --stat HEAD` 의 파일이 그 step 의 **허용 경로** 와 `phases/0-foundation/index.json` 뿐인가.
   - `npm test` 의 테스트 파일 수·테스트 수가 앞 step 보다 줄지 않았나.
   - `git status` 가 깨끗한가.
5. 다음 step 은 새 세션에서 같은 문장으로. 8 step 이 모두 `completed` 면 사용자가 코드 리뷰를 지시하고, 승인하면 `feat-0-foundation` 을 `main` 에 머지해 push 한다 (AGENTS.md **역할 분담**).

## eval/models.json (초기값)

`docs/llm.md` **모델 설정** 의 예시 그대로 (설치된 Qwen3-Coder-30B-A3B 한 항목). 원격 모델을 넣을 때는 `allowRemote: true` 와 `apiKeyEnv` 를 쓰고, 키 값은 환경 변수에만 둔다.

## LLM 워크스테이션에서 평가

ADR-012. 설계·구현은 이 워크스테이션, 실제 평가는 llama-server 가 있는 LLM 워크스테이션에서 한다. 명령·기대 출력·문제 해결은 `docs/WORKSTATION_TEST.md`.

1. LLM 워크스테이션에 Node.js 24 와 git 을 설치한다.
2. `origin`(GitHub 비공개 저장소)에서 저장소를 clone 한다. `main` 에 머지된 상태를 가져간다.
3. `npm ci` → `npm run build` → `npm test`. 테스트가 이 워크스테이션과 같게 통과해야 한다.
4. `eval/private/` 를 git 밖으로 옮긴다 (사내 공유 폴더·이동식 저장장치 등). 옮긴 뒤 `npm run eval -- validate --cases eval/private` 가 문제 없음이어야 한다.
5. llama-server 를 `--host 127.0.0.1 --port 8080` 으로 띄운다 (`docs/llm.md` **로컬 서버 준비 (사람 작업)**).
6. `npm run eval -- run --cases eval/private --models eval/models.json`. 결과는 그 PC 의 `eval/results/<실행 ID>/` 에 남는다.
7. 리뷰·판단에 필요한 것은 `report.md` 만 이 워크스테이션으로 가져온다. `results.jsonl` 에는 응답 원문(실제 값)이 들어 있으므로 git 에 넣지 않는다.
