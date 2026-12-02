import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadCaseDir, PRIVACY_KINDS, PAGE_STATES, TASK_IDS } from './cases.js';

const dir = fileURLToPath(new URL('../../eval/fixtures/', import.meta.url));
it('covers all documented scenarios and labels with valid fixture cases', () => {
  const { cases, errors } = loadCaseDir(dir);
  expect(errors).toEqual([]);
  expect(cases.every(c => c.sensitivity === 'fixture')).toBe(true);
  for (const task of TASK_IDS) expect(cases.filter(c => c.case.task === task).length).toBeGreaterThanOrEqual(2);
  expect(cases.map(c => c.case.id)).toEqual(expect.arrayContaining([
    'ads-html-own', 'ads-txt-only', 'ads-two-own', 'whois-public-before-proxy', 'whois-never-public',
    'privacy-proxy-service', 'privacy-operator-mixed', 'parking-lifecycle', 'parking-target-redesign',
  ]));
  expect(new Set(cases.flatMap(({ case: c }) => c.task === 'privacy_classify' ? c.expected.items.map(i => i.kind) : [])))
    .toEqual(new Set(PRIVACY_KINDS));
  expect(new Set(cases.flatMap(({ case: c }) => c.task === 'parking_classify' ? c.expected.documents.map(d => d.state) : [])))
    .toEqual(new Set(PAGE_STATES));
});

it('uses only synthetic identifiers and permitted public protocol names', () => {
  const result = loadCaseDir(dir);
  expect(result.errors).toEqual([]);
  for (const { file } of result.cases) {
    const raw = readFileSync(join(dir, file), 'utf8');
    for (const host of raw.match(/\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|kr|to|me|tv|cc|xyz|site|top|info|biz|ru|cn|in)\b(?!\.?[a-z0-9-])/gi) ?? []) {
      expect(['google.com', 'icann.org', 'www.icann.org', 'pagead2.googlesyndication.com'], file + ': ' + host).toContain(host.toLowerCase());
    }
    for (const id of raw.match(/pub-\d{16}/g) ?? []) expect(id, file + ': ' + id).toMatch(/^pub-0000000000000/);
    for (const ip of raw.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []) expect(ip, file + ': ' + ip).toMatch(/^(?:192\.0\.2|198\.51\.100|203\.0\.113)\./);
  }
});
