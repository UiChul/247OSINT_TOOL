import { afterEach, beforeEach, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  openStore, InvalidValueError, InvalidEvidenceError, EvidenceNotFoundError, LedgerNotFoundError,
  SchemaVersionError, type Store, type PutEvidenceInput, type AddAssertionInput, type NewLedgerRow,
} from './index.js';

let dir: string;
let evidenceDir: string;
let dbPath: string;
let store: Store;
let sequence: number;
let seconds: number;
function open() {
  return openStore({ dbPath, evidenceDir, now: () => new Date(seconds++ * 1000),
    newId: prefix => prefix + '_' + ++sequence });
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'osint-store-'));
  dbPath = join(dir, 'store.db');
  evidenceDir = join(dir, 'bytes');
  sequence = seconds = 0;
  store = open();
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function inspect<T>(fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(dbPath);
  try { return fn(db); } finally { db.close(); }
}
const domain = { type: 'domain', raw: ' Site.EXAMPLE ' } as const;
const fetchedAt = '2026-01-01T00:00:00.000Z';
const quote = 'Registrant Email: owner@site.example';
const source: PutEvidenceInput = {
  kind: 'api_response', provider: 'fixture', fetchedAt, subject: domain,
  bytes: new TextEncoder().encode(quote + '\nRegistrant Name: Example Owner\nbad@@mail.example'),
};
const assertion: AddAssertionInput = {
  subject: domain, predicate: 'registrant', object: { type: 'email', raw: 'owner@site.example' },
  evidenceId: '', quote, role: 'registrant', createdBy: 'code',
};

it('initializes schema version and retains cases, seed order and original display on reopen', () => {
  const entity = store.upsertEntity(domain);
  expect(store.upsertEntity({ ...domain, raw: 'site.example' })).toEqual(entity);
  expect(entity).toMatchObject({ value: 'site.example', display: 'Site.EXAMPLE', layer: 0 });
  expect(store.listEvents().map(e => e.type)).toEqual(['entity_added']);
  const record = store.createCase('x', [domain, { ...domain, raw: 'site.example' }]);
  expect(record.seedEntityIds).toEqual([entity.id]);
  expect(inspect(db => db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value)).toBe('2');
  store.close();
  store = open();
  expect(store.getCase(record.id)).toEqual(record);
  expect(store.findEntity('domain', 'site.example')).toEqual(entity);
  expect(existsSync(evidenceDir)).toBe(false);
});

it('closes unsupported databases', () => {
  inspect(db => db.exec("UPDATE meta SET value='999' WHERE key='schema_version'"));
  expect(open).toThrow(SchemaVersionError);
});

it('rolls back every row and event for a partially invalid case', () => {
  const invalid = { ...domain, raw: '!' };
  expect(() => store.upsertEntity(invalid)).toThrow(InvalidValueError);
  expect(() => store.createCase('x', [domain, invalid])).toThrow(InvalidValueError);
  expect(store.findEntity('domain', 'site.example')).toBeUndefined();
  expect(inspect(db => db.prepare('SELECT COUNT(*) AS n FROM cases').get()?.n)).toBe(0);
  expect(store.listEvents()).toEqual([]);
});

it('stores repeated captures separately with shared bytes and decodes invalid UTF-8', () => {
  const first = store.putEvidence(source);
  const second = store.putEvidence(source);
  expect(first.id).not.toBe(second.id);
  expect(first.sha256).toBe(second.sha256);
  expect(store.getEvidence(first.id)).toEqual(first);
  expect(store.getEntity(first.subjectEntityId!)?.value).toBe('site.example');
  expect(readdirSync(join(evidenceDir, first.sha256.slice(0, 2)))).toEqual([first.sha256 + '.bin']);
  expect(store.readEvidenceText(first.id)).toBe(new TextDecoder().decode(source.bytes));
  expect(store.readEvidenceText(store.putEvidence({ ...source, bytes: Uint8Array.of(255) }).id)).toBe('�');
  expect(() => store.readEvidenceBytes('missing')).toThrow(EvidenceNotFoundError);
});

it.each<Partial<PutEvidenceInput>>([
  { kind: 'web_page', provider: undefined }, { kind: 'dns_answer' }, { provider: undefined },
  { sourceUrl: 'ftp://site.example/' }, { fetchedAt: 'x' }, { fetchedAt: '2026-01-01' },
  { fetchedAt: '2026-01-01T00:00:00Z' },
])('rejects invalid evidence %o', patch => {
  expect(() => store.putEvidence({ ...source, ...patch })).toThrow(InvalidEvidenceError);
  expect(store.listEvents()).toEqual([]);
});

it.each(['code', 'llm:local-default'])('records a verified assertion by %s', createdBy => {
  const evidence = store.putEvidence(source);
  const result = store.addAssertion({ ...assertion, evidenceId: evidence.id, createdBy });
  expect(result.ok).toBe(true);
  if (!result.ok) throw Error(result.reason);
  const row = result.assertion;
  expect(row).toMatchObject({ independenceGroup: 'api:fixture', subjectId: evidence.subjectEntityId, createdBy });
  expect(store.listAssertions({ entityId: row.subjectId })).toEqual([row]);
  expect(store.listAssertions({ entityId: row.objectId, evidenceId: evidence.id })).toEqual([row]);
  expect(store.listEvents().filter(e => e.type === 'entity_added')).toHaveLength(2);
  expect(store.verifyAuditChain()).toEqual({ ok: true });
});

it.each<[Partial<AddAssertionInput>, string]>([
  [{ evidenceId: 'missing' }, 'evidence_not_found'],
  [{ predicate: 'lists_seller', subject: { type: 'url', raw: 'https://site.example' } }, 'predicate_not_allowed'],
  [{ predicate: 'embeds', object: { type: 'gtm_id', raw: 'GTM-0001' }, role: 'admin' }, 'invalid_role'],
  [{ role: null }, 'invalid_role'],
  [{ validFrom: '2026-02-30' }, 'invalid_date'], [{ validFrom: '2026-02-28', validTo: '2025-01-01' }, 'invalid_date'],
  [{ quote: 'absent' }, 'quote_not_in_evidence'], [{ quote: ' ' }, 'empty_quote'],
  [{ quote: 'a'.repeat(501) }, 'quote_too_long'], [{ object: { type: 'email', raw: ' ' } }, 'empty_value'],
  [{ quote: 'Example Owner' }, 'value_not_in_quote'],
  [{ quote: 'bad@@mail.example', object: { type: 'email', raw: 'bad@@mail.example' } }, 'invalid_value'],
  [{ subject: { ...domain, raw: 'absent.example' } }, 'subject_not_linked'],
])('records only the rejection for %o', (patch, reason) => {
  const evidenceId = store.putEvidence(source).id;
  const before = store.listEvents().length;
  expect(store.addAssertion({ ...assertion, evidenceId, ...patch })).toEqual({ ok: false, reason });
  expect(store.listEvents().slice(before)).toEqual([expect.objectContaining({
    type: 'assertion_rejected', payload: expect.objectContaining({ reason }),
  })]);
  expect(store.listAssertions({})).toEqual([]);
  expect(inspect(db => db.prepare('SELECT COUNT(*) AS n FROM entities').get()?.n)).toBe(1);
});

it('rejects damaged evidence on reads, duplicate captures and assertion writes', () => {
  const evidence = store.putEvidence(source);
  const events = store.listEvents();
  const path = join(evidenceDir, evidence.sha256.slice(0, 2), evidence.sha256 + '.bin');
  writeFileSync(path, quote + ' (different bytes)');
  expect(() => store.readEvidenceBytes(evidence.id)).toThrow(/SHA-256/);
  expect(() => store.readEvidenceText(evidence.id)).toThrow(/SHA-256/);
  expect(() => store.putEvidence(source)).toThrow(/SHA-256/);
  expect(() => store.addAssertion({ ...assertion, evidenceId: evidence.id })).toThrow(/SHA-256/);
  expect(store.listAssertions({})).toEqual([]);
  expect(store.listEvents()).toEqual(events);
});

it.each([1, 2, 3])('detects tail loss starting at seq %i after reopening and refuses to extend it', firstMissing => {
  for (const label of ['a', 'b', 'c']) store.createCase(label, []);
  inspect(db => db.prepare('DELETE FROM events WHERE seq >= ?').run(firstMissing));
  store.close();
  store = open();
  expect(store.verifyAuditChain()).toEqual({ ok: false, seq: firstMissing });
  expect(() => store.createCase('later', [])).toThrow(/audit/i);
  expect(store.listEvents()).toHaveLength(firstMissing - 1);
});

it('migrates a valid v1 chain and preserves its last event', () => {
  store.createCase('legacy', []);
  const events = store.listEvents();
  inspect(db => db.exec("DROP TABLE audit_head; UPDATE meta SET value='1' WHERE key='schema_version'"));
  store.close();
  store = open();
  expect(store.listEvents()).toEqual(events);
  expect(store.verifyAuditChain()).toEqual({ ok: true });
  store.createCase('next', []);
  expect(store.verifyAuditChain()).toEqual({ ok: true });
  inspect(db => db.exec('DELETE FROM events WHERE seq=2'));
  expect(store.verifyAuditChain()).toEqual({ ok: false, seq: 2 });
});

it('compares the recorded hash even when the final sequence matches', () => {
  store.createCase('first', []);
  inspect(db => db.prepare('UPDATE audit_head SET hash=?').run('0'.repeat(64)));
  expect(store.verifyAuditChain()).toEqual({ ok: false, seq: 1 });
  expect(() => store.createCase('second', [])).toThrow(/audit/i);
  expect(inspect(db => db.prepare('SELECT COUNT(*) AS n FROM cases').get()?.n)).toBe(1);
});

it('refuses to establish a checkpoint from a truncated v1 chain', () => {
  store.createCase('legacy', []);
  inspect(db => db.exec("DROP TABLE audit_head; UPDATE meta SET value='1' WHERE key='schema_version'; DELETE FROM events"));
  expect(open).toThrow(/audit/i);
  expect(inspect(db => db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value)).toBe('1');
});

it('rejects an invalid actor without writing', () => {
  expect(() => store.addAssertion({ ...assertion, createdBy: 'bot' })).toThrow(TypeError);
  expect(store.listEvents()).toEqual([]);
});

it('sums ledger rows by state in half-open windows and audits transitions', () => {
  const row: NewLedgerRow = {
    requestKey: 'a', provider: 'fixture', method: 'query', paramsJson: '{}', caseId: null, state: 'reserved',
    attempts: 1, reservedUnits: 10, actualUnits: null, reservedAt: fetchedAt, settledAt: null, note: null,
  };
  const to = '2026-01-02T00:00:00.000Z';
  for (const key of ['a', 'b', 'c', 'd']) store.insertLedger({ ...row, requestKey: key });
  store.insertLedger({ ...row, requestKey: 'end', reservedAt: to });
  const id = (key: string) => store.getLedgerByKey(key)!.id;
  store.updateLedger(id('a'), { state: 'settled', actualUnits: 12, settledAt: to });
  expect(store.listEvents().at(-1)).toMatchObject({ type: 'ledger_settled', payload: { overrun: true } });
  store.updateLedger(id('b'), { state: 'released' });
  store.updateLedger(id('c'), { state: 'unknown', note: 'timeout' });
  expect(store.listEvents().slice(-2).map(e => e.type)).toEqual(['ledger_released', 'ledger_unknown']);
  expect(store.sumLedgerUnits('fixture', fetchedAt, to)).toBe(32);
  expect(() => store.updateLedger('missing', {})).toThrow(LedgerNotFoundError);
  expect(store.verifyAuditChain()).toEqual({ ok: true });
});

it.each(["UPDATE events SET payload_json='{}' WHERE seq=3", 'DELETE FROM events WHERE seq=2'])(
  'detects audit tampering: %s', sql => {
    for (const label of ['a', 'b', 'c']) store.createCase(label, []);
    expect(store.listEvents()[0]?.prevHash).toBe('0'.repeat(64));
    expect(store.verifyAuditChain()).toEqual({ ok: true });
    inspect(db => db.exec(sql));
    expect(store.verifyAuditChain()).toEqual({ ok: false, seq: 3 });
  },
);
