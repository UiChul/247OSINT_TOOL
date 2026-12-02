import { expect, it } from 'vitest';
import { requestKey } from './request-key.js';

it('canonicalizes parameters and absent case ids', () => {
  const req = { provider: 'fixture', method: 'lookup', params: { b: 1, a: 2 } };
  const key = requestKey(req);
  expect(key).toMatch(/^[0-9a-f]{64}$/);
  expect(requestKey({ ...req, params: { a: 2, b: 1 }, caseId: undefined })).toBe(key);
  expect(requestKey({ ...req, params: { a: 3, b: 1 } })).not.toBe(key);
  expect(requestKey({ ...req, caseId: 'case_1' })).not.toBe(key);
});
