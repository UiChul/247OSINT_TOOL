import { z } from 'zod';
import { type AdsCase } from '../cases.js';
import { taskMessages, renderDocuments } from './prompts.js';
import type { TaskScore } from './types.js';
import { normalizeValue } from '../../core/normalize.js';
import { verifyQuote } from '../../core/verify.js';
import { Quoted } from './output.js';

export const AdsOutputSchema = z.object({ own_pub_ids: z.array(Quoted) });
export type AdsOutput = z.infer<typeof AdsOutputSchema>;

export function buildAdsMessages(c: AdsCase) {
  return taskMessages(c.task, { SITE: c.input.site, DOCUMENTS: renderDocuments(c.input.documents) });
}

export function emptyAdsScore(c: AdsCase): TaskScore {
  return { correct: false, counts: { tp: 0, fp: 0, fn: c.expected.own_pub_ids.length, quoted: 0, unverified: 0 } };
}

export function scoreAds(c: AdsCase, out: AdsOutput): TaskScore {
  const predicted = new Set<string>();
  const expected = new Set(c.expected.own_pub_ids);
  let fp = 0;
  let unverified = 0;
  for (const { value, quote } of out.own_pub_ids) {
    if (!c.input.documents.some(d => verifyQuote(d.text, quote, [value]).code === 'ok')) {
      unverified++;
      fp++;
      continue;
    }
    const normalized = normalizeValue('adsense_pub', value);
    if (normalized.ok) predicted.add(normalized.value);
    else fp++;
  }
  const tp = [...predicted].filter(value => expected.has(value)).length;
  fp += predicted.size - tp;
  const fn = expected.size - tp;
  return { correct: fp === 0 && fn === 0, counts: { tp, fp, fn, quoted: out.own_pub_ids.length, unverified } };
}
