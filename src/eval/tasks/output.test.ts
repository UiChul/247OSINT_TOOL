import { it, expect } from 'vitest';
import { parseOutput } from './output.js';
import { AdsOutputSchema } from './ads-own-pubid.js';
import { ParkingOutputSchema } from './parking-classify.js';
it('reports extraction and schema issues, preserving nested paths', () => {
  expect(parseOutput('{broken}', AdsOutputSchema)).toMatchObject({ error: expect.stringContaining('JSON 추출 실패: ') });
  expect(parseOutput('{"own_pub_ids":"x"}', AdsOutputSchema)).toMatchObject({ error: expect.stringContaining('출력 스키마 불일치: own_pub_ids: ') });
  expect(parseOutput('{"documents":[{"id":"d1","state":"bogus"}]}', ParkingOutputSchema)).toMatchObject({ error: expect.stringContaining('출력 스키마 불일치: documents.0.state: ') });
  expect(parseOutput('<think>…</think>{"own_pub_ids":[],"extra":1}', AdsOutputSchema)).toEqual({ok:true,value:{own_pub_ids:[]}});
});
