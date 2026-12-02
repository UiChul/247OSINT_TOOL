import type { EvidenceKind } from './types.js';

export interface EvidenceSource {
  kind: EvidenceKind;
  sourceUrl?: string | null;
  provider?: string | null;
}

export function independenceGroup(src: EvidenceSource): string {
  const { kind, sourceUrl, provider } = src;
  let host: string | undefined;
  if (sourceUrl != null) {
    const url = new URL(sourceUrl);
    if (!['http:', 'https:'].includes(url.protocol)) throw new TypeError('Expected an HTTP(S) source URL.');
    host = url.hostname;
  }
  switch (kind) {
    case 'manual_capture':
      return host ? 'web:' + host : 'manual';
    case 'web_page':
      if (!host) throw new TypeError('Missing web page URL.');
      return 'web:' + host;
    case 'archived_page': {
      if (!host || !sourceUrl) throw new TypeError('Missing archive URL.');
      const original = /^https?:\/\/web\.archive\.org\/web\/[^/]+\/(https?:\/\/.+)$/.exec(sourceUrl)?.[1];
      const originalHost = original && URL.parse(original)?.hostname;
      return originalHost ? 'web:' + originalHost : 'archive:' + host;
    }
    case 'api_response':
      if (!provider || !/^[a-z0-9_-]{1,40}$/.test(provider)) throw new TypeError('Invalid API provider.');
      return 'api:' + provider;
    case 'dns_answer':
      return 'dns';
    case 'ct_record':
      return 'ct';
  }
}
