export const MAX_QUOTE_LENGTH = 500;
export type VerifyFailCode =
  | 'empty_quote' | 'quote_too_long' | 'quote_not_in_evidence' | 'empty_value' | 'value_not_in_quote';
export type VerifyResult = { code: 'ok' } | { code: VerifyFailCode; index?: number };

export function normalizeForQuote(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function verifyQuote(evidenceText: string, quote: string, raws: readonly string[]): VerifyResult {
  const excerpt = normalizeForQuote(quote);
  if (!excerpt) return { code: 'empty_quote' };
  if (excerpt.length > MAX_QUOTE_LENGTH) return { code: 'quote_too_long' };
  if (!normalizeForQuote(evidenceText).includes(excerpt)) return { code: 'quote_not_in_evidence' };
  const values = raws.map(normalizeForQuote);
  const empty = values.indexOf('');
  if (empty >= 0) return { code: 'empty_value', index: empty };
  const missing = values.findIndex(value => !excerpt.includes(value));
  if (missing >= 0) return { code: 'value_not_in_quote', index: missing };
  return { code: 'ok' };
}
