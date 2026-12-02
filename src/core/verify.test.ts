import { describe, expect, it } from 'vitest';
import { verifyQuote } from './verify.js';

const pub = 'pub-0000000000000001';
describe('verifyQuote', () => {
  it.each([
    ['google.com, ' + pub + ', DIRECT', pub + ', DIRECT', [pub], { code: 'ok' }],
    ['a\n\n  b', 'a b', [], { code: 'ok' }],
    ['가', '가', ['가'], { code: 'ok' }],
    ['Contact: Admin@Site.example', 'contact: admin@site.example', [], { code: 'quote_not_in_evidence' }],
    ['a &amp; b', 'a & b', [], { code: 'quote_not_in_evidence' }],
    ['', ' ', [], { code: 'empty_quote' }],
    ['', 'a'.repeat(501), [], { code: 'quote_too_long' }],
    ['a'.repeat(500), 'a'.repeat(500), [], { code: 'ok' }],
    [pub, pub, ['x', ' '], { code: 'empty_value', index: 1 }],
    [pub, pub, [pub, 'pub-0000000000000002'], { code: 'value_not_in_quote', index: 1 }],
    ['a', 'b', [''], { code: 'quote_not_in_evidence' }],
  ] as const)('checks evidence %s against quote %s', (text, quote, raws, result) => {
    expect(verifyQuote(text, quote, raws)).toEqual(result);
  });
});
