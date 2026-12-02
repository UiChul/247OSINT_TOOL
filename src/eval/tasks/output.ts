import { z } from 'zod';
import { extractJsonObject } from '../../llm/index.js';
import { formatIssuePath } from '../cases.js';

export const Quoted = z.object({ value: z.string(), quote: z.string() });

export class OutputIdError extends Error {}

export function indexOutputById<T extends { id: string }>(
  field: string, input: readonly { id: string }[], output: readonly T[],
): Map<string, T> {
  const byId = new Map(output.map(item => [item.id, item]));
  if (output.length !== input.length || byId.size !== output.length || input.some(item => !byId.has(item.id))) {
    throw new OutputIdError('출력 ID 불일치: ' + field);
  }
  return byId;
}

export function parseOutput<T>(content: string, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; error: string } {
  const json = extractJsonObject(content);
  if (!json.ok) return { ok: false, error: 'JSON 추출 실패: ' + json.error };
  const parsed = schema.safeParse(json.value);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issue = parsed.error.issues[0]!;
  return { ok: false, error: '출력 스키마 불일치: ' + formatIssuePath(issue.path) + ': ' + issue.message };
}
