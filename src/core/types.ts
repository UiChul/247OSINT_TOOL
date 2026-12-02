export const ENTITY_TYPES = [
  'domain', 'url', 'ip', 'asn', 'nameserver', 'cert_sha256', 'hosting', 'registrar',
  'adsense_pub', 'analytics_id', 'gtm_id', 'favicon_hash', 'email', 'telegram',
  'discord_invite', 'phone', 'crypto_wallet', 'person_name', 'org_name', 'privacy_customer', 'person',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];
export type Layer = 0 | 1 | 2 | 3 | 4 | 5;
export const LAYER_BY_TYPE: Readonly<Record<EntityType, Layer>> = {
  domain: 0, url: 0,
  ip: 1, asn: 1, nameserver: 1, cert_sha256: 1, hosting: 1, registrar: 1,
  adsense_pub: 2, analytics_id: 2, gtm_id: 2, favicon_hash: 2,
  email: 3, telegram: 3, discord_invite: 3, phone: 3, crypto_wallet: 3,
  person_name: 4, org_name: 4, privacy_customer: 4,
  person: 5,
};

export const CONTROLS = ['operator', 'third_party', 'unknown'] as const;
export type Control = (typeof CONTROLS)[number];
export const SPECIFICITIES = ['unique', 'narrow', 'broad', 'unknown'] as const;
export type Specificity = (typeof SPECIFICITIES)[number];

export const PREDICATES = [
  'resolves_to', 'uses_nameserver', 'registered_via', 'hosted_by', 'in_asn', 'serves_cert',
  'cert_names', 'embeds', 'lists_seller', 'links_to', 'contact', 'payment', 'registrant', 'redirects_to',
] as const;
export type Predicate = (typeof PREDICATES)[number];
export const PREDICATE_RULES: Readonly<Record<Predicate, {
  subject: readonly EntityType[];
  object: readonly EntityType[];
}>> = {
  resolves_to: { subject: ['domain'], object: ['ip'] },
  uses_nameserver: { subject: ['domain'], object: ['nameserver'] },
  registered_via: { subject: ['domain'], object: ['registrar'] },
  hosted_by: { subject: ['domain', 'ip'], object: ['hosting'] },
  in_asn: { subject: ['ip'], object: ['asn'] },
  serves_cert: { subject: ['domain', 'ip'], object: ['cert_sha256'] },
  cert_names: { subject: ['cert_sha256'], object: ['domain'] },
  embeds: { subject: ['domain', 'url'], object: ['adsense_pub', 'analytics_id', 'gtm_id', 'favicon_hash'] },
  lists_seller: { subject: ['domain'], object: ['adsense_pub'] },
  links_to: { subject: ['domain', 'url'], object: ['domain', 'url', 'telegram', 'discord_invite'] },
  contact: { subject: ['domain', 'url'], object: ['email', 'telegram', 'discord_invite', 'phone'] },
  payment: { subject: ['domain', 'url'], object: ['crypto_wallet'] },
  registrant: { subject: ['domain'], object: ['person_name', 'org_name', 'email', 'phone', 'privacy_customer'] },
  redirects_to: { subject: ['domain', 'url'], object: ['domain', 'url'] },
};

export const ROLES = ['registrant', 'admin', 'tech', 'billing'] as const;
export type Role = (typeof ROLES)[number];
export const EVIDENCE_KINDS = [
  'web_page', 'archived_page', 'api_response', 'dns_answer', 'ct_record', 'manual_capture',
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];
export const ID_PREFIXES = ['case', 'ev', 'en', 'as', 'lg', 'evt', 'run'] as const;
export type IdPrefix = (typeof ID_PREFIXES)[number];
export type Now = () => Date;
export type NewId = (prefix: IdPrefix) => string;

export function isEntityType(x: string): x is EntityType {
  return ENTITY_TYPES.some(type => type === x);
}

export function isPredicate(x: string): x is Predicate {
  return PREDICATES.some(predicate => predicate === x);
}

export function isEvidenceKind(x: string): x is EvidenceKind {
  return EVIDENCE_KINDS.some(kind => kind === x);
}

export function isAllowedPredicate(p: Predicate, subjectType: EntityType, objectType: EntityType): boolean {
  const { subject, object } = PREDICATE_RULES[p];
  return subject.includes(subjectType) && object.includes(objectType);
}
