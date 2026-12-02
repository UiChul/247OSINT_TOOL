import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { runCli, USAGE, type CliDeps } from './run-cli.js';
import { loadCaseDir } from './cases.js';

const runId = '20261202-031500';
const models = { models: [{ id: 'local-a', baseUrl: 'http://localhost/v1', model: 'fixture' }] };
const documents = [{ id: 'd', label: 'main page', text: 'for sale' }];
const ads = { id: 'a', task: 'ads_own_pubid', sensitivity: 'fixture', input: { site: 'a.example', documents }, expected: { own_pub_ids: [] } };
const parking = { id: 'p', task: 'parking_classify', sensitivity: 'fixture', input: { domain: 'a.example', documents, site_hint: 'catalog' },
  expected: { documents: [{ id: 'd', state: 'for_sale' }] } };
let dir: string;
let deps: CliDeps;
let stdout: string[];
let stderr: string[];
const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => {
  const task = JSON.parse(String(init?.body)).messages[1].content.split('\n')[0];
  const content = task.includes('archived snapshots') ? JSON.stringify(parking.expected) : 'not json';
  return Response.json({ choices: [{ message: { content } }] });
});
function put(file: string, data: unknown) {
  const path = join(dir, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'osint-eval-'));
  stdout = []; stderr = []; fetch.mockClear();
  deps = { cwd: dir, fetch, env: {}, now: () => new Date('2026-12-02T03:15:00.000Z'), sleep: async () => {},
    stdout: line => stdout.push(line), stderr: line => stderr.push(line) };
  put('cases/a.json', ads);
  put('cases/p.json', parking);
  put('models.json', '\uFEFF' + JSON.stringify(models));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const run = (extra: string[] = [], folder = 'cases') => runCli(['run', '--cases', folder, '--models', 'models.json',
  '--out', 'out', ...extra], deps);

it.each([
  [], ['foo'], ['validate'], ['validate','--cases'], ['validate','--cases','x','--models','y'], ['validate','--cases=x'],
  ['run','--cases','x'], ['run','--cases','x','--models','y','--task','nope'], ['validate','--cases','x','--cases','y'],
].map(argv => ({ argv })))('reports invalid usage $argv', async ({ argv }) => {
  expect(await runCli(argv, deps)).toBe(2);
  expect(stderr).toEqual([USAGE]);
});

it('validates all repository fixtures and reports missing directories', async () => {
  expect(await runCli(['validate','--cases','missing'], deps)).toBe(1);
  expect(stderr).toEqual(['사례 폴더가 없다: missing']);
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  expect(await runCli(['validate','--cases','eval/fixtures'], { ...deps, cwd })).toBe(0);
  expect(stdout).toEqual(['사례 ' + loadCaseDir(join(cwd, 'eval/fixtures')).fileCount + '건 확인: 문제 없음']);
});

it('reports validation errors before model selection or fetch', async () => {
  put('bad/a.json', '{');
  put('bad/b.json', ads);
  for (const command of ['validate', 'run']) {
    stderr.length = 0;
    expect(command === 'run' ? await run([], 'bad') : await runCli(['validate','--cases','bad'], deps)).toBe(1);
    expect(stderr).toEqual(['오류 a.json: JSON 형식 오류', '오류 b.json: 파일 이름이 id 와 다르다', '사례 2건 중 2건 오류']);
  }
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  [null, '파일을 읽을 수 없다: models.json'], ['{', 'JSON 형식 오류'], ['{"models":[]}', '모델이 없다'],
  [JSON.stringify(models), '없는 모델 nope'],
])('explains invalid model selection', async (file, message) => {
  if (file === null) rmSync(join(dir, 'models.json'));
  else put('models.json', file);
  expect(await run(['--model','nope'])).toBe(1);
  expect(stderr).toEqual(['모델 설정 오류: ' + message]);
});

it('writes progress, JSONL and the report and refuses to overwrite a run', async () => {
  expect(await run()).toBe(0);
  const path = join('out',runId);
  expect(stdout).toEqual(['실행 ' + runId + ': 모델 1개 × 사례 2건',
    '[1/2] local-a ads_own_pubid a 형식 오류 0.0초', '[2/2] local-a parking_classify p 정답 0.0초',
    '결과: ' + join(path,'results.jsonl'), '보고서: ' + join(path,'report.md')]);
  const rows = readFileSync(join(dir,path,'results.jsonl'),'utf8').trimEnd().split('\n').map(s => JSON.parse(s));
  expect(rows.map(r => r.runId)).toEqual([runId,runId]);
  expect(readFileSync(join(dir,path,'report.md'),'utf8')).toMatch(/^# 로컬 LLM 판단 평가 보고서/);
  expect(await run()).toBe(1);
  expect(stderr).toEqual(['출력 폴더가 이미 있다: ' + path]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('filters tasks and deduplicates selected model IDs', async () => {
  expect(await run(['--task','parking_classify','--model','local-a','--model','local-a'])).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(stdout[1]).toBe('[1/1] local-a parking_classify p 정답 0.0초');
});

it('creates both output files when the selected task is empty', async () => {
  expect(await run(['--task','privacy_classify'])).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
  expect(readFileSync(join(dir,'out',runId,'results.jsonl'),'utf8')).toBe('');
});

it('blocks remote private cases with no latency suffix', async () => {
  put('eval/private/parking/p.json', { ...parking, sensitivity: 'private' });
  put('models.json', { models: [{ ...models.models[0], baseUrl: 'https://api.example/v1', allowRemote: true, apiKeyEnv: 'TEST_KEY' }] });
  deps.env = { TEST_KEY: 'fixture-key' };
  expect(await run([], 'eval/private')).toBe(0);
  expect(stdout[1]).toBe('[1/1] local-a parking_classify p 전송 차단');
  expect(fetch).not.toHaveBeenCalled();
});
