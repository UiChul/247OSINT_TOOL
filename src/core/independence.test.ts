import { describe, expect, it } from 'vitest';
import { independenceGroup, type EvidenceSource } from './independence.js';

const archive = 'https://web.archive.org/web/20200101000000id_/';
describe('independenceGroup', () => {
  it.each<[EvidenceSource, string]>([
    [{ kind: 'web_page', sourceUrl: 'https://Site.example/a' }, 'web:site.example'],
    [{ kind: 'manual_capture', sourceUrl: 'https://site.example/a' }, 'web:site.example'],
    [{ kind: 'manual_capture' }, 'manual'],
    [{ kind: 'archived_page', sourceUrl: archive + 'http://site.example/ads.txt' }, 'web:site.example'],
    [{ kind: 'archived_page', sourceUrl: 'https://archive.example/x' }, 'archive:archive.example'],
    [{ kind: 'archived_page', sourceUrl: archive + 'not-a-url' }, 'archive:web.archive.org'],
    [{ kind: 'archived_page', sourceUrl: archive + 'http://' }, 'archive:web.archive.org'],
    [{ kind: 'api_response', provider: 'domaintools' }, 'api:domaintools'],
    [{ kind: 'dns_answer' }, 'dns'],
    [{ kind: 'ct_record' }, 'ct'],
  ])('groups %o by source', (src, expected) => {
    expect(independenceGroup(src)).toBe(expected);
  });

  it.each<EvidenceSource>([
    { kind: 'web_page' }, { kind: 'archived_page' }, { kind: 'api_response' },
    { kind: 'web_page', sourceUrl: 'bad' }, { kind: 'api_response', provider: '!' },
  ])('rejects incomplete or malformed sources', src => {
    expect(() => independenceGroup(src)).toThrow(TypeError);
  });
});
