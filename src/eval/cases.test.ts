import { expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkCase, isPrivatePath, loadCaseDir, parseCaseSchema, type EvalCase } from './cases.js';

const doc = { id: 'd', label: 'record 2021-01-01', text: 'Example Owner' };
const base = { id: 'a', sensitivity: 'fixture' } as const;
const ads = { ...base, task: 'ads_own_pubid', input: { site: 'a.example', documents: [doc] }, expected: { own_pub_ids: [] } } as const;
const reg = { record_id: 'd', name: null, email: null, org: null };
const whois = { ...base, task: 'whois_pre_privacy', input: { domain: 'a.example', documents: [doc] },
  expected: { records: [{ id: 'd', privacy: 'public' }], registrant: reg } };
const item = { id: 'i', field: 'name', value: 'Example Owner' };
const privacy = { ...base, task: 'privacy_classify', input: { ...whois.input, items: [item] },
  expected: { items: [{ id: 'i', kind: 'operator' }] } };
const parking = { ...base, task: 'parking_classify', input: { ...whois.input, site_hint: 'fixture' },
  expected: { documents: [{ id: 'd', state: 'other_site' }] } };

it.each([ads, whois, privacy, parking])('parses and validates $task', c => {
  const parsed = parseCaseSchema({ ...c, extra: 1 });
  expect(parsed).toEqual({ ok: true, value: c });
  expect(checkCase(c as EvalCase)).toEqual([]);
});

it.each([
  [{ ...ads, expected: undefined }, 'expected'], [{ ...ads, task: 'nope' }, 'task'],
  [{ ...ads, input: { ...ads.input, documents: [{ ...doc, id: 'Doc1' }] } }, 'input.documents.0.id'], [[], '$'],
] as const)('reports schema issue paths', (json, path) => {
  const parsed = parseCaseSchema(json);
  expect(parsed).toMatchObject({ ok: false, errors: [expect.stringContaining('스키마 오류 ' + path + ': ')] });
});

it.each([
  [{ ...ads, input: { ...ads.input, documents: [doc, doc] } }, ['문서 id 가 중복된다']],
  [{ ...ads, expected: { own_pub_ids: ['ca-pub-0000000000000001'] } }, ['own_pub_ids 는 정규화된 값이어야 한다']],
  [{ ...ads, expected: { own_pub_ids: Array(2).fill('pub-0000000000000001') } }, ['own_pub_ids 는 정규화된 값이어야 한다']],
  [{ ...whois, expected: { ...whois.expected, records: [] } },
    ['records 는 문서마다 하나씩 있어야 한다', 'registrant.record_id 는 public 기록이어야 한다']],
  [{ ...whois, expected: { ...whois.expected, records: [{ id: 'd', privacy: 'hidden' }] } }, ['registrant.record_id 는 public 기록이어야 한다']],
  [{ ...whois, expected: { ...whois.expected, registrant: { ...reg, record_id: 'missing', name: 'x' } } },
    ['registrant.record_id 는 public 기록이어야 한다']],
  [{ ...whois, expected: { ...whois.expected, registrant: { ...reg, record_id: null, org: 'x' } } },
    ['record_id 가 null 이면 모든 필드가 null 이어야 한다']],
  [{ ...whois, expected: { ...whois.expected, registrant: { ...reg, name: 'Missing Name', email: 'missing@example.example' } } },
    ['등록자 값이 기록 원문에 없다: name', '등록자 값이 기록 원문에 없다: email']],
  [{ ...privacy, input: { ...privacy.input, items: [item, item] }, expected: { items: [] } },
    ['항목 id 가 중복된다', 'expected.items 는 입력 항목마다 하나씩 있어야 한다']],
  [{ ...parking, expected: { documents: [] } }, ['expected.documents 는 문서마다 하나씩 있어야 한다']],
] as const)('checks internal consistency', (c, errors) => expect(checkCase(c as EvalCase)).toEqual(errors));

it.each([
  [String.raw`C:\r\eval\private\ads\a.json`, true], ['/r/eval/private/a.json', true], ['/r/Eval/PRIVATE/a.json', true],
  ['/r/eval/private-old/a.json', false], ['/r/myeval/private/a.json', false], ['/r/eval/fixtures/a.json', false],
] as const)('detects private file %s', (path, value) => expect(isPrivatePath(path)).toBe(value));

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'osint-cases-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
function put(file: string, data: unknown) {
  const path = join(dir, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
}

it('loads BOM files recursively in code-unit order and reports duplicate ids for every participant', () => {
  put('Z/b/b.json', '\uFEFF' + JSON.stringify({ ...ads, id: 'b' }));
  put('a/a.json', ads);
  put('a/README.md', '');
  expect(loadCaseDir(dir).cases.map(c => c.file)).toEqual(['Z/b/b.json', 'a/a.json']);
  put('zz/a.json', ads);
  put('zz/broken.json', '{');
  const result = loadCaseDir(dir);
  expect(result.fileCount).toBe(4);
  expect(result.cases.map(c => c.file)).toEqual(['Z/b/b.json']);
  expect(result.errors.map(e => e.message)).toEqual(['id 가 중복된다: a', 'id 가 중복된다: a', 'JSON 형식 오류']);
});

it('checks each file path even when given a parent directory', () => {
  put('eval/private/ads/a.json', ads);
  put('other/b.json', { ...ads, id: 'b', sensitivity: 'private' });
  expect(loadCaseDir(dir).errors.map(e => e.message)).toEqual([
    '비공개 폴더의 사례는 sensitivity 가 private 여야 한다', '비공개 사례는 eval/private 아래에만 둔다',
  ]);
  put('eval/private/ads/a.json', { ...ads, sensitivity: 'private' });
  expect(loadCaseDir(join(dir, 'eval')).cases[0]?.sensitivity).toBe('private');
});

it('reports filename errors before in-case errors', () => {
  put('wrong.json', { ...ads, input: { ...ads.input, documents: [doc, doc] } });
  expect(loadCaseDir(dir).errors.map(e => e.message)).toEqual(['파일 이름이 id 와 다르다', '문서 id 가 중복된다']);
});
