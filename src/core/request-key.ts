import { canonicalJson, sha256Hex } from './hash.js';
export interface RequestKeyInput { provider: string; method: string; params: Record<string, unknown>; caseId?: string }
export function requestKey({ provider, method, params, caseId }: RequestKeyInput): string {
  return sha256Hex(canonicalJson({ provider, method, params, caseId: caseId ?? null }));
}
