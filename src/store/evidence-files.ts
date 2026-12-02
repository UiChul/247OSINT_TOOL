import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sha256Hex } from '../core/hash.js';
import { EvidenceNotFoundError, EvidenceIntegrityError } from './types.js';

export function evidenceFilePath(evidenceDir: string, sha256: string): string {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new TypeError('Invalid SHA-256 digest.');
  return join(evidenceDir, sha256.slice(0, 2), sha256 + '.bin');
}

export function writeEvidenceFile(evidenceDir: string, sha256: string, bytes: Uint8Array): void {
  const path = evidenceFilePath(evidenceDir, sha256);
  if (existsSync(path)) {
    readEvidenceFile(evidenceDir, sha256);
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  // Publish complete bytes atomically, including when two stores capture the same content.
  const staging = mkdtempSync(join(dirname(path), '.capture-'));
  try {
    const file = join(staging, 'bytes');
    writeFileSync(file, bytes);
    try { linkSync(file, path); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      readEvidenceFile(evidenceDir, sha256);
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export function readEvidenceFile(evidenceDir: string, sha256: string): Uint8Array {
  const path = evidenceFilePath(evidenceDir, sha256);
  let bytes: Uint8Array;
  try { bytes = readFileSync(path); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new EvidenceNotFoundError(sha256);
    throw error;
  }
  if (sha256Hex(bytes) !== sha256) throw new EvidenceIntegrityError('Evidence SHA-256 mismatch: ' + sha256);
  return bytes;
}
