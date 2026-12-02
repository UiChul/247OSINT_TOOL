import { createHash } from 'node:crypto';

export function canonicalJson(value: unknown): string {
  return encode(value, new Set());
}

function encode(value: unknown, ancestors: Set<object>): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) {
    return JSON.stringify(value);
  }
  if (typeof value !== 'object') throw new TypeError('Expected a JSON value.');
  if (ancestors.has(value)) throw new TypeError('Circular JSON value.');
  ancestors.add(value);

  const parts: string[] = [];
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) parts.push(encode(value[i], ancestors));
    ancestors.delete(value);
    return '[' + parts.join(',') + ']';
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) throw new TypeError('Expected a plain object.');
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record).sort()) {
    const field = record[key];
    if (field !== undefined) parts.push(JSON.stringify(key) + ':' + encode(field, ancestors));
  }
  ancestors.delete(value);
  return '{' + parts.join(',') + '}';
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}
