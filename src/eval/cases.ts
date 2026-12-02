import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { z } from 'zod';
import { normalizeValue } from '../core/normalize.js';
import type { Sensitivity } from '../llm/index.js';

export const TASK_IDS = ['ads_own_pubid', 'whois_pre_privacy', 'privacy_classify', 'parking_classify'] as const;
export type TaskId = (typeof TASK_IDS)[number];
export const PRIVACY_KINDS = ['operator', 'proxy_shared', 'proxy_customer', 'proxy_per_domain', 'redacted', 'registrar'] as const;
export type PrivacyKind = (typeof PRIVACY_KINDS)[number];
export const PAGE_STATES = ['target_site', 'other_site', 'parked', 'for_sale', 'unavailable'] as const;
export type PageState = (typeof PAGE_STATES)[number];

const id = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const text = z.string().min(1);
const document = z.object({ id, label: text.max(200), text });
const documents = z.array(document).min(1);
const item = z.object({ id, field: text, value: text });
export type CaseDocument = z.infer<typeof document>;
export type CaseItem = z.infer<typeof item>;
const base = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/), sensitivity: z.enum(['fixture', 'private']),
  source: z.string().optional(), notes: z.string().optional() });
const ads = base.extend({ task: z.literal('ads_own_pubid'), input: z.object({ site: text, documents }),
  expected: z.object({ own_pub_ids: z.array(z.string()) }) });
const nullable = z.string().nullable();
const whois = base.extend({ task: z.literal('whois_pre_privacy'), input: z.object({ domain: text, documents }),
  expected: z.object({ records: z.array(z.object({ id: z.string(), privacy: z.enum(['public', 'hidden']) })),
    registrant: z.object({ record_id: nullable, name: nullable, org: nullable, email: nullable }) }) });
const privacy = base.extend({ task: z.literal('privacy_classify'), input: z.object({ domain: text, documents, items: z.array(item).min(1) }),
  expected: z.object({ items: z.array(z.object({ id, kind: z.enum(PRIVACY_KINDS) })) }) });
const parking = base.extend({ task: z.literal('parking_classify'), input: z.object({ domain: text, site_hint: text, documents }),
  expected: z.object({ documents: z.array(z.object({ id: z.string(), state: z.enum(PAGE_STATES) })) }) });
const schema = z.discriminatedUnion('task', [ads, whois, privacy, parking]);
export type AdsCase = z.infer<typeof ads>;
export type WhoisCase = z.infer<typeof whois>;
export type PrivacyCase = z.infer<typeof privacy>;
export type ParkingCase = z.infer<typeof parking>;
export type EvalCase = z.infer<typeof schema>;

export function formatIssuePath(path: readonly PropertyKey[]): string {
  return path.map(String).join('.') || '$';
}
export type ParseCaseResult = { ok: true; value: EvalCase } | { ok: false; errors: string[] };
export function parseCaseSchema(json: unknown): ParseCaseResult {
  const result = schema.safeParse(json);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, errors: result.error.issues.map(i => '스키마 오류 ' + formatIssuePath(i.path) + ': ' + i.message) };
}

function idSet(items: { id: string }[]) { return new Set(items.map(i => i.id)); }
function covers(expected: { id: string }[], ids: Set<string>) {
  return expected.length === ids.size && idSet(expected).size === ids.size && expected.every(e => ids.has(e.id));
}

export function checkCase(c: EvalCase): string[] {
  const errors: string[] = [];
  const docs = idSet(c.input.documents);
  if (docs.size !== c.input.documents.length) errors.push('문서 id 가 중복된다');
  switch (c.task) {
    case 'ads_own_pubid': {
      const ids = c.expected.own_pub_ids;
      if (new Set(ids).size !== ids.length || ids.some(id => {
        const n = normalizeValue('adsense_pub', id);
        return !n.ok || n.value !== id;
      })) errors.push('own_pub_ids 는 정규화된 값이어야 한다');
      break;
    }
    case 'whois_pre_privacy': {
      const { records, registrant } = c.expected;
      const fields = ['name', 'org', 'email'] as const;
      if (!covers(records, docs)) errors.push('records 는 문서마다 하나씩 있어야 한다');
      if (registrant.record_id !== null && !(docs.has(registrant.record_id) &&
          records.some(r => r.id === registrant.record_id && r.privacy === 'public'))) {
        errors.push('registrant.record_id 는 public 기록이어야 한다');
      }
      if (registrant.record_id === null && fields.some(f => registrant[f] !== null)) {
        errors.push('record_id 가 null 이면 모든 필드가 null 이어야 한다');
      }
      const record = c.input.documents.find(d => d.id === registrant.record_id);
      for (const f of fields) {
        const value = registrant[f];
        if (record && value !== null && !record.text.includes(value)) errors.push('등록자 값이 기록 원문에 없다: ' + f);
      }
      break;
    }
    case 'privacy_classify': {
      const ids = idSet(c.input.items);
      if (ids.size !== c.input.items.length) errors.push('항목 id 가 중복된다');
      if (!covers(c.expected.items, ids)) errors.push('expected.items 는 입력 항목마다 하나씩 있어야 한다');
      break;
    }
    case 'parking_classify':
      if (!covers(c.expected.documents, docs)) errors.push('expected.documents 는 문서마다 하나씩 있어야 한다');
  }
  return errors;
}

export function isPrivatePath(absPath: string): boolean {
  return absPath.replaceAll('\\', '/').toLowerCase().includes('/eval/private/');
}
export interface LoadedCase { file: string; case: EvalCase; sensitivity: Sensitivity }
export interface CaseFileError { file: string; message: string }
export interface CaseDirResult { fileCount: number; cases: LoadedCase[]; errors: CaseFileError[] }

export function loadCaseDir(dir: string): CaseDirResult {
  const files: string[] = [];
  function walk(prefix: string) {
    for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
      const file = prefix + entry.name;
      if (entry.isDirectory()) walk(file + '/');
      if (entry.isFile() && entry.name.endsWith('.json')) files.push(file);
    }
  }
  walk('');
  const realDir = realpathSync(dir);
  const counts = new Map<string, number>();
  const parsed = files.sort().map(file => {
    const text = readFileSync(join(dir, file), 'utf8').replace(/^\uFEFF/, '');
    let json: unknown;
    try { json = JSON.parse(text); } catch { return { file, result: { ok: false, errors: ['JSON 형식 오류'] } as const }; }
    const result = parseCaseSchema(json);
    if (result.ok) counts.set(result.value.id, (counts.get(result.value.id) ?? 0) + 1);
    return { file, result };
  });

  const cases: LoadedCase[] = [];
  const errors: CaseFileError[] = [];
  for (const { file, result } of parsed) {
    if (!result.ok) {
      errors.push(...result.errors.map(message => ({ file, message })));
      continue;
    }
    const c = result.value;
    const privateFile = isPrivatePath(resolve(dir, file)) || isPrivatePath(join(realDir, file));
    const messages: string[] = [];
    if (basename(file) !== c.id + '.json') messages.push('파일 이름이 id 와 다르다');
    if (counts.get(c.id)! > 1) messages.push('id 가 중복된다: ' + c.id);
    if (privateFile && c.sensitivity !== 'private') messages.push('비공개 폴더의 사례는 sensitivity 가 private 여야 한다');
    if (!privateFile && c.sensitivity === 'private') messages.push('비공개 사례는 eval/private 아래에만 둔다');
    messages.push(...checkCase(c));
    if (messages.length) errors.push(...messages.map(message => ({ file, message })));
    else cases.push({ file, case: c, sensitivity: privateFile ? 'private' : c.sensitivity });
  }
  return { fileCount: files.length, cases, errors };
}
