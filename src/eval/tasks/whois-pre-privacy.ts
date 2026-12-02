import { z } from 'zod';
import { type WhoisCase } from '../cases.js';
import { taskMessages, renderDocuments } from './prompts.js';
import type { TaskScore } from './types.js';
import { normalizeValue } from '../../core/normalize.js';
import { verifyQuote } from '../../core/verify.js';
import { indexOutputById, Quoted } from './output.js';

export const WhoisOutputSchema = z.object({
  records: z.array(z.object({ id: z.string(), privacy: z.enum(['public', 'hidden']) })),
  registrant: z.object({ record_id: z.string().nullable(), name: Quoted.nullable(), org: Quoted.nullable(), email: Quoted.nullable() }),
});
export type WhoisOutput = z.infer<typeof WhoisOutputSchema>;

export function buildWhoisMessages(c: WhoisCase) {
  return taskMessages(c.task, { DOMAIN: c.input.domain, DOCUMENTS: renderDocuments(c.input.documents) });
}

export function emptyWhoisScore(c: WhoisCase): TaskScore {
  return { correct: false, counts: { records: c.expected.records.length, recordsCorrect: 0, fields: 3,
    fieldsCorrect: 0, quoted: 0, unverified: 0 } };
}

export function scoreWhois(c: WhoisCase, out: WhoisOutput): TaskScore {
  const byId = indexOutputById('records', c.input.documents, out.records);
  const records = c.expected.records.length;
  const recordsCorrect = c.expected.records.filter(r => byId.get(r.id)?.privacy === r.privacy).length;
  const doc = c.input.documents.find(d => d.id === out.registrant.record_id);
  let fieldsCorrect = 0;
  let quoted = 0;
  let unverified = 0;
  for (const field of ['name', 'org', 'email'] as const) {
    const actual = out.registrant[field];
    const expected = c.expected.registrant[field];
    if (actual === null) {
      if (expected === null) fieldsCorrect++;
      continue;
    }
    quoted++;
    if (!doc || verifyQuote(doc.text, actual.quote, [actual.value]).code !== 'ok') {
      unverified++;
      continue;
    }
    if (expected === null) continue;
    const type = field === 'email' ? 'email' : 'person_name';
    const a = normalizeValue(type, actual.value);
    const b = normalizeValue(type, expected);
    if (a.ok && b.ok && a.value === b.value) fieldsCorrect++;
  }
  const correct = recordsCorrect === records && fieldsCorrect === 3 && out.registrant.record_id === c.expected.registrant.record_id;
  return { correct, counts: { records, recordsCorrect, fields: 3, fieldsCorrect, quoted, unverified } };
}
