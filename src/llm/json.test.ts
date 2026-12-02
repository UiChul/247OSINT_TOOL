import { it, expect } from 'vitest';
import { extractJsonObject } from './json.js';
it.each(['{"a":1}', '  {"a":1}  ', '{"a":1}\nDone.', '```json\n{"a":1}\n```',
  'Here: {"a":1} done', '<think>{"a":0}</think>{"a":1}'])('extracts an object from %s', text => {
  expect(extractJsonObject(text)).toEqual({ ok: true, value: { a: 1 } });
});
it.each([
  ['<think>{}', '<think> 가 닫히지 않았다'], ['[1,2]', 'JSON 객체를 찾지 못했다'],
  ['null', 'JSON 객체를 찾지 못했다'], ['}{', 'JSON 객체를 찾지 못했다'], ['{a:1}', 'JSON 해석 실패'],
])('rejects %s', (text, error) => expect(extractJsonObject(text)).toEqual({ ok: false, error }));
