import { it, expect } from 'vitest';
import { parseModelsFile, ModelConfigError, isLocalEndpoint } from './config.js';
const a = { id: 'a', baseUrl: 'http://127.0.0.1:8080/v1/', model: 'fixture' };

it('applies defaults and strips trailing slashes', () => {
  expect(parseModelsFile({ models: [a] })).toEqual([{ ...a, baseUrl: a.baseUrl.slice(0, -1),
    temperature: 0, maxTokens: 4096, timeoutMs: 600000, jsonMode: 'json_object', allowRemote: false }]);
});
it.each([
  [{ models: [] }, '모델이 없다'], [{ models: [a, a] }, 'id 가 중복된다: a'],
  [{ models: [{ ...a, id: 'A' }] }, '설정 형식 오류 models.0.id:'],
  [{ models: [{ ...a, baseUrl: 'ftp://site.example' }] }, '설정 형식 오류 models.0.baseUrl:'],
  [{ models: [{ ...a, apiKeyEnv: 'lower' }] }, '설정 형식 오류 models.0.apiKeyEnv:'],
  [{ models: [{ ...a, maxTokens: 0 }] }, '설정 형식 오류 models.0.maxTokens:'],
  [{ models: [{ ...a, apiKey: 'fixture' }] }, '설정 형식 오류 '],
  [{ models: [a], extra: 1 }, '설정 형식 오류 '],
  [{ models: [{ ...a, extraBody: { messages: [] } }] }, 'a: extraBody 에 messages 를 넣을 수 없다'],
  [{ models: [{ ...a, baseUrl: 'https://api.example/v1' }] }, 'a: 원격 엔드포인트는 allowRemote: true 가 필요하다'],
] as const)('reports configuration errors in order', (input, message) => {
  expect(() => parseModelsFile(input)).toThrow(ModelConfigError);
  expect(() => parseModelsFile(input)).toThrow(message);
});
it.each([
  ['http://localhost:1/v1', true], ['http://127.0.0.1:8080', true], ['http://[::1]:8080', true],
  ['http://192.168.0.2:8080', false], ['https://api.example/v1', false], ['x', false],
] as const)('classifies %s', (url, local) => expect(isLocalEndpoint(url)).toBe(local));
