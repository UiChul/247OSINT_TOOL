import type { Control, EntityType, EvidenceKind, Layer, Predicate, Role, Specificity } from '../core/types.js';
import type { VerifyFailCode } from '../core/verify.js';

export interface ValueRef { type: EntityType; raw: string }
export interface EntityRecord {
  id: string; type: EntityType; value: string; display: string; layer: Layer;
  control: Control; specificity: Specificity; firstSeenAt: string;
}
export interface EvidenceRecord {
  id: string; sha256: string; kind: EvidenceKind; sourceUrl: string | null; provider: string | null;
  subjectEntityId: string | null; fetchedAt: string; contentType: string | null; byteLength: number;
  independenceGroup: string; createdAt: string;
}
export interface AssertionRecord {
  id: string; subjectId: string; predicate: Predicate; objectId: string; evidenceId: string; quote: string;
  role: Role | null; validFrom: string | null; validTo: string | null; independenceGroup: string;
  createdBy: string; createdAt: string;
}
export interface CaseRecord { id: string; label: string; createdAt: string; seedEntityIds: string[] }
export type LedgerState = 'reserved' | 'settled' | 'released' | 'unknown';
export interface LedgerEntry {
  id: string; requestKey: string; provider: string; method: string; paramsJson: string; caseId: string | null;
  state: LedgerState; attempts: number; reservedUnits: number; actualUnits: number | null;
  reservedAt: string; settledAt: string | null; note: string | null;
}
export type EventType =
  | 'case_created' | 'evidence_added' | 'entity_added' | 'assertion_added' | 'assertion_rejected'
  | 'ledger_reserved' | 'ledger_settled' | 'ledger_released' | 'ledger_unknown' | 'gate_refused';
export interface EventRecord {
  seq: number; id: string; at: string; type: EventType; payload: Record<string, unknown>;
  prevHash: string; hash: string;
}
export interface PutEvidenceInput {
  kind: EvidenceKind; bytes: Uint8Array; fetchedAt: string;
  sourceUrl?: string; provider?: string; subject?: ValueRef; contentType?: string;
}
export interface AddAssertionInput {
  subject: ValueRef; predicate: Predicate; object: ValueRef; evidenceId: string; quote: string;
  role?: Role | null; validFrom?: string | null; validTo?: string | null; createdBy: string;
}
export type AssertionRejectReason =
  | 'evidence_not_found' | 'predicate_not_allowed' | 'invalid_role' | 'invalid_date'
  | 'subject_not_linked' | VerifyFailCode | 'invalid_value';
export type AddAssertionResult =
  | { ok: true; assertion: AssertionRecord }
  | { ok: false; reason: AssertionRejectReason };
export type NewLedgerRow = Omit<LedgerEntry, 'id'>;
export type LedgerPatch = Partial<Pick<LedgerEntry,
  'state' | 'attempts' | 'reservedUnits' | 'actualUnits' | 'reservedAt' | 'settledAt' | 'note'>>;

export interface Store {
  close(): void;
  createCase(label: string, seeds: readonly ValueRef[]): CaseRecord;
  getCase(id: string): CaseRecord | undefined;
  upsertEntity(ref: ValueRef): EntityRecord;
  getEntity(id: string): EntityRecord | undefined;
  findEntity(type: EntityType, normalizedValue: string): EntityRecord | undefined;
  putEvidence(input: PutEvidenceInput): EvidenceRecord;
  getEvidence(id: string): EvidenceRecord | undefined;
  readEvidenceBytes(id: string): Uint8Array;
  readEvidenceText(id: string): string;
  addAssertion(input: AddAssertionInput): AddAssertionResult;
  listAssertions(filter: { entityId?: string; evidenceId?: string }): AssertionRecord[];
  insertLedger(row: NewLedgerRow): LedgerEntry;
  updateLedger(id: string, patch: LedgerPatch): LedgerEntry;
  getLedger(id: string): LedgerEntry | undefined;
  getLedgerByKey(requestKey: string): LedgerEntry | undefined;
  sumLedgerUnits(provider: string, fromIso: string, toIso: string): number;
  appendEvent(type: EventType, payload: Record<string, unknown>): EventRecord;
  listEvents(): EventRecord[];
  verifyAuditChain(): { ok: true } | { ok: false; seq: number };
}
export class InvalidValueError extends Error {}
export class InvalidEvidenceError extends Error {}
export class EvidenceNotFoundError extends Error {}
export class EvidenceIntegrityError extends Error {}
export class AuditIntegrityError extends Error {}
export class LedgerNotFoundError extends Error {}
export class SchemaVersionError extends Error {}
