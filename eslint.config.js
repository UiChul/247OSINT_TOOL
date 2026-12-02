// 아키텍처 규칙(AGENTS.md)을 강제한다. 표는 docs/SETUP.md **ESLint 규칙**.
// flat config 에서 같은 규칙은 뒤 설정이 앞 설정을 덮어쓰므로, 폴더마다 no-restricted-imports 를 한 번에 완성해 둔다.
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const ARCH = 'AGENTS.md 아키텍처 규칙';

const SQLITE = { name: 'node:sqlite', message: `node:sqlite 는 src/store/ 에서만 쓴다 (${ARCH}).` };
const FS = ['node:fs', 'fs', 'node:fs/promises', 'fs/promises'].map((name) => ({
  name,
  message: `파일 입출력은 src/store/ 에서만 한다 (${ARCH}).`,
}));

/** 상대 경로로 다른 src 폴더를 가리키는 import (예: ../store/x.js, ../../llm/y.js). */
const folders = (...names) => ({
  regex: `^(\\.\\./)+(${names.join('|')})(/|$)`,
  message: `의존 방향 위반 (${ARCH}).`,
});

/** src/core: createHash·domainToASCII·isIP 만 허용하고 그 밖의 Node 내장 모듈은 전부 금지. */
const CORE_ALLOWED = { crypto: ['createHash'], url: ['domainToASCII'], net: ['isIP'] };
const CORE_NODE = builtinModules.flatMap((mod) => {
  const bare = mod.startsWith('node:') ? mod.slice('node:'.length) : mod;
  const names = mod.startsWith('node:') ? [mod] : [mod, `node:${mod}`];
  const allow = CORE_ALLOWED[bare];
  return names.map((name) =>
    allow
      ? { name, allowImportNames: allow, message: `src/core/ 는 ${name} 에서 ${allow.join(', ')} 만 쓴다 (${ARCH}).` }
      : { name, message: `src/core/ 는 순수 로직이라 ${name} 을 쓰지 않는다 (${ARCH}).` },
  );
});

const FETCH = { name: 'fetch', message: `네트워크 호출은 src/llm/ 에서 주입받은 fetch 로만 한다 (${ARCH}).` };
const PROCESS = { name: 'process', message: `src/core/ 는 process 를 쓰지 않는다 (${ARCH}).` };

export default defineConfig(
  { ignores: ['dist/**', 'node_modules/**', 'eval/private/**', 'eval/results/**', 'data/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  { languageOptions: { globals: globals.node } },

  // ---- import 제한: 폴더마다 완성된 목록 ----
  {
    files: ['src/**/*.ts'],
    ignores: ['src/store/**'],
    rules: { 'no-restricted-imports': ['error', { paths: [SQLITE] }] },
  },
  {
    files: ['src/store/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [folders('llm', 'gate', 'eval')] }] },
  },
  {
    files: ['src/llm/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: [SQLITE, ...FS], patterns: [folders('store', 'gate', 'eval')] }] },
  },
  {
    files: ['src/gate/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: [SQLITE, ...FS], patterns: [folders('llm', 'eval')] }] },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: CORE_NODE, patterns: [folders('store', 'llm', 'gate', 'eval')] }] },
  },

  // ---- 전역 fetch: src/llm/ 과 src/eval/cli.ts 밖 금지 ----
  {
    files: ['src/**/*.ts'],
    ignores: ['src/llm/**', 'src/eval/cli.ts'],
    rules: { 'no-restricted-globals': ['error', FETCH] },
  },

  // ---- src/core: 순수 로직 ----
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', FETCH, PROCESS],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: `시각은 주입한다 (now: () => Date, ${ARCH}).` },
        { object: 'Math', property: 'random', message: `src/core/ 는 결정적이어야 한다 (${ARCH}).` },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: `인자 없는 new Date() 대신 주입한 now() 를 쓴다 (${ARCH}).`,
        },
      ],
    },
  },
);
