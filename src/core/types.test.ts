import { describe, expect, it } from 'vitest';
import {
  CONTROLS, ENTITY_TYPES, EVIDENCE_KINDS, ID_PREFIXES, LAYER_BY_TYPE, PREDICATES,
  ROLES, SPECIFICITIES, isAllowedPredicate, isEntityType, isEvidenceKind, isPredicate,
  type EntityType, type Predicate,
} from './types.js';

const layers = {
  domain: 0, url: 0, ip: 1, asn: 1, nameserver: 1, cert_sha256: 1, hosting: 1, registrar: 1,
  adsense_pub: 2, analytics_id: 2, gtm_id: 2, favicon_hash: 2, email: 3, telegram: 3,
  discord_invite: 3, phone: 3, crypto_wallet: 3, person_name: 4, org_name: 4,
  privacy_customer: 4, person: 5,
};

const rules: [Predicate, EntityType[], EntityType[]][] = [
  ['resolves_to', ['domain'], ['ip']],
  ['uses_nameserver', ['domain'], ['nameserver']],
  ['registered_via', ['domain'], ['registrar']],
  ['hosted_by', ['domain', 'ip'], ['hosting']],
  ['in_asn', ['ip'], ['asn']],
  ['serves_cert', ['domain', 'ip'], ['cert_sha256']],
  ['cert_names', ['cert_sha256'], ['domain']],
  ['embeds', ['domain', 'url'], ['adsense_pub', 'analytics_id', 'gtm_id', 'favicon_hash']],
  ['lists_seller', ['domain'], ['adsense_pub']],
  ['links_to', ['domain', 'url'], ['domain', 'url', 'telegram', 'discord_invite']],
  ['contact', ['domain', 'url'], ['email', 'telegram', 'discord_invite', 'phone']],
  ['payment', ['domain', 'url'], ['crypto_wallet']],
  ['registrant', ['domain'], ['person_name', 'org_name', 'email', 'phone', 'privacy_customer']],
  ['redirects_to', ['domain', 'url'], ['domain', 'url']],
];

describe('model tables', () => {
  it('preserves the documented vocabulary and order', () => {
    expect(ENTITY_TYPES).toEqual(Object.keys(layers));
    expect(LAYER_BY_TYPE).toEqual(layers);
    expect(PREDICATES).toEqual(rules.map(([predicate]) => predicate));
    expect(EVIDENCE_KINDS).toEqual([
      'web_page', 'archived_page', 'api_response', 'dns_answer', 'ct_record', 'manual_capture',
    ]);
    expect(CONTROLS).toEqual(['operator', 'third_party', 'unknown']);
    expect(SPECIFICITIES).toEqual(['unique', 'narrow', 'broad', 'unknown']);
    expect(ROLES).toEqual(['registrant', 'admin', 'tech', 'billing']);
    expect(ID_PREFIXES).toEqual(['case', 'ev', 'en', 'as', 'lg', 'evt', 'run']);
  });

  it('recognizes members of each vocabulary', () => {
    expect(ENTITY_TYPES.every(isEntityType)).toBe(true);
    expect(PREDICATES.every(isPredicate)).toBe(true);
    expect(EVIDENCE_KINDS.every(isEvidenceKind)).toBe(true);
    expect(isEntityType('constructor')).toBe(false);
    expect(isPredicate('domain')).toBe(false);
    expect(isEvidenceKind('WEB_PAGE')).toBe(false);
  });

  it.each(rules)('%s accepts exactly its subject and object types', (predicate, subjects, objects) => {
    for (const subject of ENTITY_TYPES) {
      for (const object of ENTITY_TYPES) {
        expect(isAllowedPredicate(predicate, subject, object), `${subject} → ${object}`)
          .toBe(subjects.includes(subject) && objects.includes(object));
      }
    }
  });
});
