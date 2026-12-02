import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex } from './hash.js';

describe('canonicalJson', () => {
  it('sorts keys recursively while preserving array order', () => {
    expect(canonicalJson({ b: 1, a: [3, { d: 1, c: 2 }] })).toBe('{"a":[3,{"c":2,"d":1}],"b":1}');
    expect(canonicalJson({ 2: true, 10: false })).toBe('{"10":false,"2":true}');
  });

  it('omits undefined properties and preserves null', () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });

  it('accepts plain objects with a null prototype and escapes JSON strings', () => {
    const record = Object.create(null);
    record['"'] = 'line\n';
    expect(canonicalJson(record)).toBe(JSON.stringify(record));
  });

  it.each([
    NaN, Infinity, -Infinity, 1n, () => 0, Symbol('x'), undefined, [undefined],
    new Date(0), new Uint8Array(1), new Map(), { a: new Date(0) },
  ].map((value) => ({ value })))('rejects unsupported values (case $i)', ({ value }) => {
    expect(() => canonicalJson(value)).toThrow(TypeError);
  });
});

describe('sha256Hex', () => {
  it('returns the SHA-256 digest in lowercase hex', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('hashes UTF-8 strings and their bytes identically', () => {
    const input = '한국.example';
    expect(sha256Hex(input)).toBe(sha256Hex(new TextEncoder().encode(input)));
  });
});
