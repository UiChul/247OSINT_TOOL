import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite';
import { canonicalJson, sha256Hex } from '../core/hash.js';
import { independenceGroup } from '../core/independence.js';
import { normalizeValue } from '../core/normalize.js';
import { LAYER_BY_TYPE, ROLES, isAllowedPredicate, isEvidenceKind, isPredicate, type Now, type NewId } from '../core/types.js';
import { verifyQuote } from '../core/verify.js';
import { readEvidenceFile, writeEvidenceFile } from './evidence-files.js';
import { AUDIT_HEAD_SQL, SCHEMA_SQL, SCHEMA_VERSION } from './schema.js';
import {
  AuditIntegrityError, InvalidEvidenceError, InvalidValueError, EvidenceNotFoundError, LedgerNotFoundError, SchemaVersionError,
  type Store, type EntityRecord, type CaseRecord, type EvidenceRecord, type AssertionRecord, type AddAssertionResult,
  type AssertionRejectReason, type EventRecord, type EventType, type LedgerEntry, type ValueRef,
} from './types.js';

export interface OpenStoreOptions { dbPath: string; evidenceDir: string; now: Now; newId: NewId }

type Row = Record<string, SQLOutputValue>;

function decodeRow<T>(row: Row): T {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), value,
  ])) as T;
}

function validDate(date: string | null): boolean {
  if (date === null) return true;
  const ms = Date.parse(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}

const genesis = '0'.repeat(64);
type AuditHead = Pick<EventRecord, 'seq' | 'hash'>;
const emptyHead: AuditHead = { seq: 0, hash: genesis };
function eventHash(prevHash: string, { id, at, type, payload }: Omit<EventRecord, 'hash' | 'prevHash' | 'seq'>) {
  return sha256Hex(prevHash + '\n' + canonicalJson({ id, at, type, payload }));
}

type StoredEvent = Omit<EventRecord, 'payload'> & { payloadJson: string };
function decodeEvent(row: Row): EventRecord {
  const { payloadJson, ...event } = decodeRow<StoredEvent>(row);
  return { ...event, payload: JSON.parse(payloadJson) };
}

function scanAuditChain(db: DatabaseSync): { ok: true; head: AuditHead } | { ok: false; seq: number } {
  let head = emptyHead;
  for (const row of db.prepare('SELECT * FROM events ORDER BY seq').iterate()) {
    try {
      const event = decodeEvent(row);
      if (event.prevHash === head.hash && event.hash === eventHash(head.hash, event)) {
        head = { seq: event.seq, hash: event.hash };
        continue;
      }
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
    }
    return { ok: false, seq: Number(row.seq) };
  }
  return { ok: true, head };
}

export function openStore({ dbPath, evidenceDir, now, newId }: OpenStoreOptions): Store {
  const db = new DatabaseSync(dbPath);
  const timestamp = () => now().toISOString();

  function transaction<T>(begin: 'BEGIN' | 'BEGIN IMMEDIATE', fn: () => T): T {
    db.exec(begin);
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function write<T>(fn: () => T): T {
    return transaction('BEGIN IMMEDIATE', fn);
  }

  try {
    db.exec('PRAGMA foreign_keys = ON');
    if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    write(() => {
      let head: AuditHead = emptyHead;
      if (!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get()) {
        db.exec(SCHEMA_SQL);
      } else {
        const version = db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value;
        if (version === String(SCHEMA_VERSION)) return;
        if (version !== '1') throw new SchemaVersionError('Unsupported schema version.');
        const scan = scanAuditChain(db);
        if (!scan.ok) throw new AuditIntegrityError('Invalid legacy audit chain at sequence ' + scan.seq);
        head = scan.head;
        const allocated = db.prepare("SELECT seq FROM sqlite_sequence WHERE name='events'").get()?.seq ?? 0;
        if (allocated !== head.seq) throw new AuditIntegrityError('Legacy audit tail is missing.');
      }
      db.exec(AUDIT_HEAD_SQL);
      db.prepare('INSERT INTO audit_head (singleton,seq,hash) VALUES (1,?,?)').run(head.seq, head.hash);
      db.prepare("INSERT OR REPLACE INTO meta VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
    });
  } catch (error) {
    db.close();
    throw error;
  }

  function one<T>(sql: string, ...args: SQLInputValue[]): T | undefined {
    const row = db.prepare(sql).get(...args);
    return row && decodeRow<T>(row);
  }

  function checkAuditHead(actual: AuditHead): ReturnType<Store['verifyAuditChain']> {
    const saved = one<AuditHead>('SELECT seq,hash FROM audit_head WHERE singleton=1');
    if (saved && actual.seq === saved.seq && actual.hash === saved.hash) return { ok: true };
    const seq = saved && saved.seq > actual.seq ? actual.seq + 1 : actual.seq;
    return { ok: false, seq };
  }

  function append(type: EventType, payload: Record<string, unknown>): EventRecord {
    const tail = one<AuditHead>('SELECT seq,hash FROM events ORDER BY seq DESC LIMIT 1') ?? emptyHead;
    const check = checkAuditHead(tail);
    if (!check.ok) throw new AuditIntegrityError('Invalid audit head at sequence ' + check.seq);
    const prevHash = tail.hash;
    const payloadJson = canonicalJson(payload);
    const event = { id: newId('evt'), at: timestamp(), type, payload: JSON.parse(payloadJson) };
    const hash = eventHash(prevHash, event);
    const result = db.prepare('INSERT INTO events (id,at,type,payload_json,prev_hash,hash) VALUES (?,?,?,?,?,?)')
      .run(event.id, event.at, type, payloadJson, prevHash, hash);
    const seq = Number(result.lastInsertRowid);
    db.prepare('UPDATE audit_head SET seq=?,hash=? WHERE singleton=1').run(seq, hash);
    return { ...event, prevHash, hash, seq };
  }

  const findEntity: Store['findEntity'] = (type, value) =>
    one<EntityRecord>('SELECT * FROM entities WHERE type=? AND value=?', type, value);
  function upsert(ref: ValueRef): EntityRecord {
    const result = normalizeValue(ref.type, ref.raw);
    if (!result.ok) throw new InvalidValueError(result.error);
    const existing = findEntity(ref.type, result.value);
    if (existing) return existing;
    const entity: EntityRecord = { id: newId('en'), type: ref.type, value: result.value, display: ref.raw.trim(),
      layer: LAYER_BY_TYPE[ref.type], control: 'unknown', specificity: 'unknown', firstSeenAt: timestamp() };
    db.prepare('INSERT INTO entities (id,type,value,display,layer,control,specificity,first_seen_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(entity.id, entity.type, entity.value, entity.display, entity.layer, entity.control, entity.specificity, entity.firstSeenAt);
    append('entity_added', { entityId: entity.id, type: entity.type, value: entity.value });
    return entity;
  }

  const getEvidence = (id: string) => one<EvidenceRecord>('SELECT * FROM evidence WHERE id=?', id);
  function readEvidenceBytes(id: string): Uint8Array {
    const record = getEvidence(id);
    if (!record) throw new EvidenceNotFoundError(id);
    return readEvidenceFile(evidenceDir, record.sha256);
  }

  const getLedger = (id: string) => one<LedgerEntry>('SELECT * FROM ledger WHERE id=?', id);
  function auditLedger(row: LedgerEntry) {
    const ledgerId = row.id;
    switch (row.state) {
      case 'reserved':
        return append('ledger_reserved', { ledgerId, provider: row.provider, method: row.method,
          requestKey: row.requestKey, units: row.reservedUnits });
      case 'settled':
        return append('ledger_settled', { ledgerId, actualUnits: row.actualUnits, overrun: (row.actualUnits ?? 0) > row.reservedUnits });
      case 'released':
        return append('ledger_released', { ledgerId });
      case 'unknown':
        return append('ledger_unknown', { ledgerId, note: row.note });
    }
  }

  return {
    close: () => db.close(),
    createCase: (label, seeds) => write(() => {
      const id = newId('case');
      const createdAt = timestamp();
      db.prepare('INSERT INTO cases VALUES (?,?,?)').run(id, label, createdAt);
      const seedEntityIds = [...new Set(seeds.map(seed => upsert(seed).id))];
      const link = db.prepare('INSERT INTO case_seeds VALUES (?,?)');
      for (const seed of seedEntityIds) link.run(id, seed);
      append('case_created', { caseId: id, label, seedEntityIds });
      return { id, label, createdAt, seedEntityIds };
    }),
    getCase(id) {
      const record = one<Omit<CaseRecord, 'seedEntityIds'>>('SELECT * FROM cases WHERE id=?', id);
      if (!record) return undefined;
      const seeds = db.prepare('SELECT entity_id FROM case_seeds WHERE case_id=? ORDER BY rowid').all(id);
      return { ...record, seedEntityIds: seeds.map(row => String(row.entity_id)) };
    },
    upsertEntity: ref => write(() => upsert(ref)),
    getEntity: id => one<EntityRecord>('SELECT * FROM entities WHERE id=?', id),
    findEntity,
    putEvidence: input => write(() => {
      const { kind, fetchedAt, bytes } = input;
      const ms = Date.parse(fetchedAt);
      if (!Number.isFinite(ms) || new Date(ms).toISOString() !== fetchedAt) throw new InvalidEvidenceError('Invalid fetchedAt.');
      if (!isEvidenceKind(kind) || (kind !== 'api_response' && input.provider != null)) {
        throw new InvalidEvidenceError('Invalid evidence kind or provider.');
      }
      let group: string;
      try { group = independenceGroup(input); } catch (error) {
        if (error instanceof TypeError) throw new InvalidEvidenceError(error.message);
        throw error;
      }
      const id = newId('ev');
      const sha256 = sha256Hex(bytes);
      const row: EvidenceRecord = { id, sha256, kind, sourceUrl: input.sourceUrl ?? null, provider: input.provider ?? null,
        subjectEntityId: input.subject ? upsert(input.subject).id : null, fetchedAt, contentType: input.contentType ?? null,
        byteLength: bytes.byteLength, independenceGroup: group, createdAt: timestamp() };
      db.prepare('INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, sha256, kind, row.sourceUrl, row.provider,
        row.subjectEntityId, fetchedAt, row.contentType, row.byteLength, group, row.createdAt);
      append('evidence_added', { evidenceId: id, sha256, kind });
      writeEvidenceFile(evidenceDir, sha256, bytes);
      return row;
    }),
    getEvidence, readEvidenceBytes,
    readEvidenceText: id => new TextDecoder().decode(readEvidenceBytes(id)),
    addAssertion: input => write((): AddAssertionResult => {
      const { evidenceId, predicate, subject, object, quote, createdBy } = input;
      if (!['code', 'human'].includes(createdBy) && !/^llm:[a-z0-9][a-z0-9._-]{0,63}$/.test(createdBy)) {
        throw new TypeError('Invalid assertion creator.');
      }
      function reject(reason: AssertionRejectReason): AddAssertionResult {
        append('assertion_rejected', { evidenceId, predicate, reason });
        return { ok: false, reason };
      }
      const evidence = getEvidence(evidenceId);
      if (!evidence) return reject('evidence_not_found');
      if (!isPredicate(predicate) || !isAllowedPredicate(predicate, subject.type, object.type)) return reject('predicate_not_allowed');
      const role = input.role ?? null;
      if (predicate === 'registrant' ? !role || !ROLES.includes(role) : role !== null) return reject('invalid_role');
      const validFrom = input.validFrom ?? null;
      const validTo = input.validTo ?? null;
      if (!validDate(validFrom) || !validDate(validTo) || (validFrom && validTo && validFrom > validTo)) return reject('invalid_date');
      const text = new TextDecoder().decode(readEvidenceFile(evidenceDir, evidence.sha256));
      const check = verifyQuote(text, quote, [object.raw]);
      if (check.code !== 'ok') return reject(check.code);
      const subjectValue = normalizeValue(subject.type, subject.raw);
      if (!subjectValue.ok || !normalizeValue(object.type, object.raw).ok) return reject('invalid_value');
      if (verifyQuote(text, quote, [subject.raw]).code !== 'ok' &&
          findEntity(subject.type, subjectValue.value)?.id !== evidence.subjectEntityId) return reject('subject_not_linked');
      const subjectId = upsert(subject).id;
      const objectId = upsert(object).id;
      const id = newId('as');
      const independenceGroup = evidence.independenceGroup;
      const createdAt = timestamp();
      db.prepare('INSERT INTO assertions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, subjectId, predicate, objectId, evidenceId,
        quote, role, validFrom, validTo, independenceGroup, createdBy, createdAt);
      append('assertion_added', { assertionId: id, subjectId, predicate, objectId, evidenceId });
      return { ok: true, assertion: { id, subjectId, predicate, objectId, evidenceId, quote, role, validFrom, validTo,
        independenceGroup, createdBy, createdAt } };
    }),
    listAssertions({ entityId, evidenceId }) {
      return db.prepare('SELECT * FROM assertions WHERE (? IS NULL OR subject_id=? OR object_id=?) ' +
        'AND (? IS NULL OR evidence_id=?) ORDER BY created_at,id')
        .all(entityId ?? null, entityId ?? null, entityId ?? null, evidenceId ?? null, evidenceId ?? null)
        .map(row => decodeRow<AssertionRecord>(row));
    },
    insertLedger: row => write(() => {
      const id = newId('lg');
      db.prepare('INSERT INTO ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, row.requestKey, row.provider,
        row.method, row.paramsJson, row.caseId, row.state, row.attempts, row.reservedUnits, row.actualUnits,
        row.reservedAt, row.settledAt, row.note);
      append('ledger_reserved', { ledgerId: id, provider: row.provider, method: row.method, requestKey: row.requestKey, units: row.reservedUnits });
      return { ...row, id };
    }),
    updateLedger: (id, patch) => write(() => {
      const existing = getLedger(id);
      if (!existing) throw new LedgerNotFoundError(id);
      const row = { ...existing, ...patch };
      db.prepare('UPDATE ledger SET state=?, attempts=?, reserved_units=?, actual_units=?, reserved_at=?, settled_at=?, note=? WHERE id=?')
        .run(row.state, row.attempts, row.reservedUnits, row.actualUnits, row.reservedAt, row.settledAt, row.note, id);
      auditLedger(row);
      return row;
    }),
    getLedger,
    getLedgerByKey: key => one<LedgerEntry>('SELECT * FROM ledger WHERE request_key=?', key),
    sumLedgerUnits(provider, fromIso, toIso) {
      const row = db.prepare("SELECT COALESCE(SUM(CASE state WHEN 'settled' THEN actual_units WHEN 'released' THEN 0 " +
        'ELSE reserved_units END), 0) AS units FROM ledger WHERE provider=? AND reserved_at>=? AND reserved_at<?')
        .get(provider, fromIso, toIso);
      return Number(row?.units);
    },
    appendEvent: (type, payload) => write(() => append(type, payload)),
    listEvents: () => db.prepare('SELECT * FROM events ORDER BY seq').all().map(decodeEvent),
    verifyAuditChain: () => transaction('BEGIN', () => {
      const scan = scanAuditChain(db);
      return scan.ok ? checkAuditHead(scan.head) : scan;
    }),
  };
}
