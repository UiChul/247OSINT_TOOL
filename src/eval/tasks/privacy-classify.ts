import { z } from 'zod';
import { PRIVACY_KINDS, type PrivacyCase } from '../cases.js';
import { taskMessages, renderDocuments, renderItems } from './prompts.js';
import type { TaskScore } from './types.js';
import { indexOutputById } from './output.js';

export const PrivacyOutputSchema = z.object({ items: z.array(z.object({ id: z.string(), kind: z.enum(PRIVACY_KINDS) })) });
export type PrivacyOutput = z.infer<typeof PrivacyOutputSchema>;

export function buildPrivacyMessages(c: PrivacyCase) {
  return taskMessages(c.task, { DOMAIN: c.input.domain, DOCUMENTS: renderDocuments(c.input.documents), ITEMS: renderItems(c.input.items) });
}

export function emptyPrivacyScore(c: PrivacyCase): TaskScore {
  const expected = c.expected.items;
  return { correct: false, counts: { items: expected.length, itemsCorrect: 0,
    nonOperator: expected.filter(i => i.kind !== 'operator').length, falseOperator: 0,
    customer: expected.filter(i => i.kind === 'proxy_customer').length, customerHit: 0 } };
}

export function scorePrivacy(c: PrivacyCase, out: PrivacyOutput): TaskScore {
  const byId = indexOutputById('items', c.input.items, out.items);
  let itemsCorrect = 0;
  let falseOperator = 0;
  let customerHit = 0;
  for (const { id, kind } of c.expected.items) {
    const actual = byId.get(id)?.kind;
    if (actual === kind) itemsCorrect++;
    if (kind !== 'operator' && actual === 'operator') falseOperator++;
    if (kind === 'proxy_customer' && kind === actual) customerHit++;
  }
  return { correct: itemsCorrect === c.expected.items.length,
    counts: { ...emptyPrivacyScore(c).counts, itemsCorrect, falseOperator, customerHit } };
}
