import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { evidenceFilePath, readEvidenceFile, writeEvidenceFile } from './evidence-files.js';
import { EvidenceNotFoundError } from './types.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'osint-store-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const digest = 'ab' + 'c'.repeat(62);

it('stores immutable bytes at the sharded path', () => {
  expect(evidenceFilePath(dir, digest)).toBe(join(dir, 'ab', digest + '.bin'));
  expect(() => readEvidenceFile(dir, digest)).toThrow(EvidenceNotFoundError);
  writeEvidenceFile(dir, digest, Uint8Array.of(0, 255));
  writeEvidenceFile(dir, digest, Uint8Array.of(1));
  expect([...readEvidenceFile(dir, digest)]).toEqual([0, 255]);
});

it.each(['../x', digest.toUpperCase()])('rejects invalid digest %s for every operation', hash => {
  expect(() => evidenceFilePath(dir, hash)).toThrow(TypeError);
  expect(() => readEvidenceFile(dir, hash)).toThrow(TypeError);
  expect(() => writeEvidenceFile(dir, hash, Uint8Array.of(1))).toThrow(TypeError);
});
