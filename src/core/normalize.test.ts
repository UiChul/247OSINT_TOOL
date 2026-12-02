import { describe, expect, it } from 'vitest';
import { normalizeValue } from './normalize.js';
import { ENTITY_TYPES, type EntityType } from './types.js';

const valid: [EntityType, string, string][] = [
  ['domain', ' Example.COM. ', 'example.com'],
  ['domain', '한국.example', 'xn--3e0b707e.example'],
  ['nameserver', '한국.example', 'xn--3e0b707e.example'],
  ['email', 'Desk@한국.example', 'desk@xn--3e0b707e.example'],
  ['nameserver', ' NS_1.Example. ', 'ns_1.example'],
  ['url', 'HTTPS://Example.COM:443/a?b=1#x', 'https://example.com/a?b=1'],
  ['ip', '2001:DB8:0:0:0:0:0:1', '2001:db8::1'],
  ['ip', '198.51.100.7', '198.51.100.7'],
  ['asn', 'as013335', 'AS13335'],
  ['asn', '4294967295', 'AS4294967295'],
  ['cert_sha256', Array<string>(32).fill('AB').join(':'), 'ab'.repeat(32)],
  ['adsense_pub', 'ca-pub-0000000000000001', 'pub-0000000000000001'],
  ['analytics_id', 'g-abc123def0', 'G-ABC123DEF0'],
  ['analytics_id', 'ua-0001-1', 'UA-0001-1'],
  ['gtm_id', 'gtm-000a', 'GTM-000A'],
  ['favicon_hash', '-0001', '-0001'],
  ['favicon_hash', 'CD'.repeat(16), 'cd'.repeat(16)],
  ['email', 'Admin@Example.COM', 'admin@example.com'],
  ['telegram', 'https://t.me/Example_Channel', 'example_channel'],
  ['telegram', 'http://telegram.me/@Example_Channel/', 'example_channel'],
  ['discord_invite', 'https://discord.com/invite/Ex-ample/', 'Ex-ample'],
  ['discord_invite', 'discord.gg/Ab', 'Ab'],
  ['phone', '+82 10-0000-0000', '+821000000000'],
  ['phone', '(000) 000-0000', '0000000000'],
  ['crypto_wallet', '0xABCDEF0000000000000000000000000000000001', '0xabcdef0000000000000000000000000000000001'],
  ['crypto_wallet', 'Ab'.repeat(13), 'Ab'.repeat(13)],
];

const invalid: [EntityType, string][] = [
  ['domain', '192.0.2.1'], ['domain', 'localhost'], ['domain', '127.1'],
  ['domain', 'bad..example'], ['domain', 'a'.repeat(64) + '.example'],
  ['domain', Array<string>(4).fill('a'.repeat(63)).join('.')],
  ['nameserver', 'ns.example..'], ['url', 'ftp://example.com/'], ['url', 'http://'],
  ['ip', 'fe80::1%1'], ['ip', '[::1]'], ['asn', 'AS4294967296'],
  ['cert_sha256', '00'], ['adsense_pub', 'pub-123'], ['analytics_id', 'UA-1-1'],
  ['gtm_id', 'GTM-1'], ['favicon_hash', 'xyz'], ['email', 'a@b@example.com'],
  ['email', '@example.com'], ['email', 'a b@example.com'], ['email', 'a@127.1'],
  ['telegram', '@abc'], ['discord_invite', 'a'], ['phone', '12345'], ['phone', '000+0000'],
  ['crypto_wallet', '0x!'],
];

const textTypes = ['hosting', 'registrar', 'person_name', 'org_name', 'privacy_customer', 'person'] as const;

describe('normalizeValue', () => {
  it.each(['/extra', '\\extra', '?query', '#fragment'])('rejects a URL suffix %s in host fields', suffix => {
    const host = 'site.example' + suffix;
    expect(normalizeValue('domain', host).ok).toBe(false);
    expect(normalizeValue('nameserver', host).ok).toBe(false);
    expect(normalizeValue('email', 'contact@' + host).ok).toBe(false);
  });
  it.each(valid)('%s normalizes %s', (type, raw, value) => {
    expect(normalizeValue(type, raw)).toEqual({ ok: true, value });
  });

  it.each(invalid)('%s rejects %s', (type, raw) => {
    expect(normalizeValue(type, raw).ok).toBe(false);
  });

  it.each(textTypes)('%s normalizes text and enforces length after normalization', (type) => {
    for (const raw of ['  Example   Holdings LLC ', 'Ｅxample\tHoldings\nLLC']) {
      expect(normalizeValue(type, raw)).toEqual({ ok: true, value: 'example holdings llc' });
    }
    expect(normalizeValue(type, 'a'.repeat(200)).ok).toBe(true);
    expect(normalizeValue(type, 'a'.repeat(201)).ok).toBe(false);
    expect(normalizeValue(type, '').ok).toBe(false);
  });

  it.each(ENTITY_TYPES)('%s handles malformed inputs without throwing', (type) => {
    for (const raw of ['', ' ', '%%%', 'http://', '[::1]', 'a'.repeat(1000)]) {
      expect(() => normalizeValue(type, raw)).not.toThrow();
    }
  });
});
