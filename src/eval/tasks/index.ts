import type { EvalCase } from '../cases.js';
import type { ChatMessage } from '../../llm/index.js';
import type { ScoreResult, TaskScore } from './types.js';
import { OutputIdError, parseOutput } from './output.js';
import type { z } from 'zod';
import { AdsOutputSchema, buildAdsMessages, emptyAdsScore, scoreAds } from './ads-own-pubid.js';
import { WhoisOutputSchema, buildWhoisMessages, emptyWhoisScore, scoreWhois } from './whois-pre-privacy.js';
import { PrivacyOutputSchema, buildPrivacyMessages, emptyPrivacyScore, scorePrivacy } from './privacy-classify.js';
import { ParkingOutputSchema, buildParkingMessages, emptyParkingScore, scoreParking } from './parking-classify.js';
export * from './types.js';
export * from './output.js';
export * from './prompts.js';

export function buildMessages(c: EvalCase): ChatMessage[] {
  switch (c.task) {
    case 'ads_own_pubid': return buildAdsMessages(c);
    case 'whois_pre_privacy': return buildWhoisMessages(c);
    case 'privacy_classify': return buildPrivacyMessages(c);
    case 'parking_classify': return buildParkingMessages(c);
  }
}
export function emptyScore(c: EvalCase): TaskScore {
  switch (c.task) {
    case 'ads_own_pubid': return emptyAdsScore(c);
    case 'whois_pre_privacy': return emptyWhoisScore(c);
    case 'privacy_classify': return emptyPrivacyScore(c);
    case 'parking_classify': return emptyParkingScore(c);
  }
}
export function scoreContent(c: EvalCase, content: string): ScoreResult {
  function score<C, T>(input: C, schema: z.ZodType<T>, grade: (c: C, output: T) => TaskScore): ScoreResult {
    const parsed = parseOutput(content, schema);
    if (!parsed.ok) return parsed;
    try {
      return { ok: true, score: grade(input, parsed.value) };
    } catch (error) {
      if (error instanceof OutputIdError) return { ok: false, error: error.message };
      throw error;
    }
  }
  switch (c.task) {
    case 'ads_own_pubid': return score(c, AdsOutputSchema, scoreAds);
    case 'whois_pre_privacy': return score(c, WhoisOutputSchema, scoreWhois);
    case 'privacy_classify': return score(c, PrivacyOutputSchema, scorePrivacy);
    case 'parking_classify': return score(c, ParkingOutputSchema, scoreParking);
  }
}
