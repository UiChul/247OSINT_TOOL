import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';
import type { EntityType } from './types.js';

export type NormalizeResult = { ok: true; value: string } | { ok: false; error: string };

function success(value: string): NormalizeResult {
  return { ok: true, value };
}

function invalid(type: EntityType): NormalizeResult {
  return { ok: false, error: `Invalid ${type} value.` };
}

function match(type: EntityType, value: string, pattern: RegExp): NormalizeResult {
  return pattern.test(value) ? success(value) : invalid(type);
}

function normalizeDomain(raw: string): NormalizeResult {
  const host = raw.trim().replace(/\.$/, '').toLowerCase();
  if (/[\\/?#]/.test(host) || isIP(host)) return invalid('domain');
  const ascii = domainToASCII(host);
  if (!ascii || isIP(ascii) || !/^[a-z0-9_.-]+$/.test(ascii) || ascii.length > 253) {
    return invalid('domain');
  }
  const labels = ascii.split('.');
  if (labels.length < 2 || labels.some(label => !label || label.length > 63)) return invalid('domain');
  return success(ascii);
}

function normalizeUrl(value: string): NormalizeResult {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return invalid('url');
    url.hash = '';
    return success(url.href);
  } catch {
    return invalid('url');
  }
}

export function normalizeValue(type: EntityType, raw: string): NormalizeResult {
  const value = raw.trim();
  switch (type) {
    case 'domain':
    case 'nameserver':
      return normalizeDomain(value);
    case 'url':
      return normalizeUrl(value);
    case 'ip': {
      if (value.includes('%')) return invalid(type);
      const version = isIP(value);
      if (version === 4) return success(value);
      if (version === 6) return success(new URL(`http://[${value}]`).hostname.slice(1, -1));
      return invalid(type);
    }
    case 'asn': {
      const digits = value.toUpperCase().replace(/^AS/, '');
      if (!/^\d{1,10}$/.test(digits) || Number(digits) > 4294967295) return invalid(type);
      return success(`AS${Number(digits)}`);
    }
    case 'cert_sha256':
      return match(type, value.replace(/[\s:]/g, '').toLowerCase(), /^[0-9a-f]{64}$/);
    case 'adsense_pub':
      return match(type, value.toLowerCase().replace(/^ca-/, ''), /^pub-\d{16}$/);
    case 'analytics_id':
      return match(type, value.toUpperCase(), /^(?:UA-\d{4,10}-\d{1,4}|G-[A-Z0-9]{6,12})$/);
    case 'gtm_id':
      return match(type, value.toUpperCase(), /^GTM-[A-Z0-9]{4,10}$/);
    case 'favicon_hash':
      if (/^-?\d{1,11}$/.test(value)) return success(value);
      return match(type, value.toLowerCase(), /^[0-9a-f]{32,64}$/);
    case 'email': {
      const parts = value.split('@');
      const [local, host] = parts;
      if (parts.length !== 2 || !local || /\s/.test(local) || !host) return invalid(type);
      const domain = normalizeDomain(host);
      return domain.ok ? success(`${local.toLowerCase()}@${domain.value}`) : invalid(type);
    }
    case 'telegram': {
      const handle = value.replace(/^https?:\/\//, '').replace(/^(?:t|telegram)\.me\//, '')
        .replace(/^@/, '').replace(/\/$/, '').toLowerCase();
      return match(type, handle, /^[a-z][a-z0-9_]{4,31}$/);
    }
    case 'discord_invite': {
      const code = value.replace(/^https?:\/\//, '').replace(/^(?:discord\.gg\/|discord\.com\/invite\/)/, '')
        .replace(/\/$/, '');
      return match(type, code, /^[A-Za-z0-9-]{2,32}$/);
    }
    case 'phone': {
      if (!/^\+?[\d\s.()-]+$/.test(value)) return invalid(type);
      const digits = value.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) return invalid(type);
      return success(value.startsWith('+') ? '+' + digits : digits);
    }
    case 'crypto_wallet':
      if (/^0x[0-9a-fA-F]{40}$/.test(value)) return success(value.toLowerCase());
      return match(type, value, /^[A-Za-z0-9]{25,90}$/);
    case 'hosting':
    case 'registrar':
    case 'person_name':
    case 'org_name':
    case 'privacy_customer':
    case 'person': {
      const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
      return name.length >= 1 && name.length <= 200 ? success(name) : invalid(type);
    }
  }
}
