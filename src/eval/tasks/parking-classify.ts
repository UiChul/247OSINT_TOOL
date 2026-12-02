import { z } from 'zod';
import { PAGE_STATES, type ParkingCase } from '../cases.js';
import { taskMessages, renderDocuments } from './prompts.js';
import type { TaskScore } from './types.js';
import { indexOutputById } from './output.js';

export const ParkingOutputSchema = z.object({ documents: z.array(z.object({ id: z.string(), state: z.enum(PAGE_STATES) })) });
export type ParkingOutput = z.infer<typeof ParkingOutputSchema>;

export function buildParkingMessages(c: ParkingCase) {
  return taskMessages(c.task, { DOMAIN: c.input.domain, DOCUMENTS: renderDocuments(c.input.documents), SITE_HINT: c.input.site_hint });
}

export function emptyParkingScore(c: ParkingCase): TaskScore {
  return { correct: false, counts: { docs: c.expected.documents.length, docsCorrect: 0,
    nonTarget: c.expected.documents.filter(d => d.state !== 'target_site').length, falseTarget: 0 } };
}

export function scoreParking(c: ParkingCase, out: ParkingOutput): TaskScore {
  const byId = indexOutputById('documents', c.input.documents, out.documents);
  let docsCorrect = 0;
  let falseTarget = 0;
  for (const { id, state } of c.expected.documents) {
    const actual = byId.get(id)?.state;
    if (actual === state) docsCorrect++;
    if (state !== 'target_site' && actual === 'target_site') falseTarget++;
  }
  return { correct: docsCorrect === c.expected.documents.length, counts: { ...emptyParkingScore(c).counts, docsCorrect, falseTarget } };
}
