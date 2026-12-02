import { z } from 'zod';

const modelSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
  baseUrl: z.string().refine(value => ['http:', 'https:'].includes(URL.parse(value)?.protocol ?? ''))
    .transform(value => value.replace(/^[^?#]+/, base => base.replace(/\/+$/, ''))),
  model: z.string(),
  apiKeyEnv: z.string().regex(/^[A-Z_][A-Z0-9_]*$/).optional(),
  allowRemote: z.boolean().default(false),
  temperature: z.number().min(0).max(2).default(0),
  maxTokens: z.int().min(1).max(32768).default(4096),
  timeoutMs: z.int().min(1000).max(3600000).default(600000),
  jsonMode: z.enum(['json_object', 'none']).default('json_object'),
  seed: z.int().optional(),
  extraBody: z.record(z.string(), z.unknown()).optional(),
});
const modelsSchema = z.strictObject({ models: z.array(modelSchema) });
export type ModelConfig = z.infer<typeof modelSchema>;
export class ModelConfigError extends Error {}

export function isLocalEndpoint(baseUrl: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(URL.parse(baseUrl)?.hostname ?? '');
}

export function parseModelsFile(json: unknown): ModelConfig[] {
  const parsed = modelsSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new ModelConfigError('설정 형식 오류 ' + (issue.path.join('.') || '$') + ': ' + issue.message);
  }
  const { models } = parsed.data;
  if (!models.length) throw new ModelConfigError('모델이 없다');
  const ids = new Set<string>();
  for (const { id } of models) {
    if (ids.has(id)) throw new ModelConfigError('id 가 중복된다: ' + id);
    ids.add(id);
  }
  for (const { id, extraBody } of models) {
    const key = ['model', 'messages', 'stream'].find(key => extraBody && Object.hasOwn(extraBody, key));
    if (key) throw new ModelConfigError(id + ': extraBody 에 ' + key + ' 를 넣을 수 없다');
  }
  for (const { id, baseUrl, allowRemote } of models) {
    if (!isLocalEndpoint(baseUrl) && !allowRemote) throw new ModelConfigError(id + ': 원격 엔드포인트는 allowRemote: true 가 필요하다');
  }
  return models;
}
