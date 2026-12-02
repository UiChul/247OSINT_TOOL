export const SCHEMA_VERSION = 2;
export const AUDIT_HEAD_SQL = `
CREATE TABLE audit_head (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1), seq INTEGER NOT NULL, hash TEXT NOT NULL
);
`;
export const SCHEMA_SQL = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE cases (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE case_seeds (
  case_id TEXT NOT NULL REFERENCES cases(id), entity_id TEXT NOT NULL REFERENCES entities(id),
  PRIMARY KEY (case_id, entity_id)
);
CREATE TABLE evidence (
  id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, kind TEXT NOT NULL,
  source_url TEXT, provider TEXT, subject_entity_id TEXT REFERENCES entities(id),
  fetched_at TEXT NOT NULL, content_type TEXT, byte_length INTEGER NOT NULL,
  independence_group TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE entities (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, value TEXT NOT NULL, display TEXT NOT NULL,
  layer INTEGER NOT NULL, control TEXT NOT NULL, specificity TEXT NOT NULL,
  first_seen_at TEXT NOT NULL, UNIQUE (type, value)
);
CREATE TABLE assertions (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES entities(id), predicate TEXT NOT NULL,
  object_id TEXT NOT NULL REFERENCES entities(id), evidence_id TEXT NOT NULL REFERENCES evidence(id),
  quote TEXT NOT NULL, role TEXT, valid_from TEXT, valid_to TEXT,
  independence_group TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE ledger (
  id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE, provider TEXT NOT NULL, method TEXT NOT NULL,
  params_json TEXT NOT NULL, case_id TEXT, state TEXT NOT NULL, attempts INTEGER NOT NULL,
  reserved_units INTEGER NOT NULL, actual_units INTEGER, reserved_at TEXT NOT NULL,
  settled_at TEXT, note TEXT
);
CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, at TEXT NOT NULL,
  type TEXT NOT NULL, payload_json TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE INDEX idx_assertions_subject ON assertions(subject_id);
CREATE INDEX idx_assertions_object ON assertions(object_id);
CREATE INDEX idx_ledger_provider_time ON ledger(provider, reserved_at);
`;
