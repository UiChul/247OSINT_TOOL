import { it, expect } from 'vitest';
import { buildMessages, scoreContent, emptyScore } from './index.js';
import { buildAdsMessages } from './ads-own-pubid.js';
import type { AdsCase } from '../cases.js';
import { buildWhoisMessages } from './whois-pre-privacy.js';
import type { WhoisCase } from '../cases.js';
import { buildPrivacyMessages } from './privacy-classify.js';
import type { PrivacyCase } from '../cases.js';
import { buildParkingMessages } from './parking-classify.js';
import type { ParkingCase } from '../cases.js';

it('dispatches ads_own_pubid and retains failure count order', () => {
  const c: AdsCase = {"id":"case-0","task":"ads_own_pubid","sensitivity":"fixture","input":{"site":"a.example","documents":[{"id":"sales","label":"label sales","text":"google.com, pub-0000000000000001, DIRECT\ngoogle.com, pub-0000000000000002, DIRECT\ngoogle.com, pub-0000000000000003, DIRECT\ngoogle.com, pub-123, DIRECT"},{"id":"home","label":"label home","text":"<ins data-ad-client=\"ca-pub-0000000000000001\">"}]},"expected":{"own_pub_ids":["pub-0000000000000001"]}};
  expect(buildMessages(c)).toEqual(buildAdsMessages(c));
  expect(scoreContent(c, '{')).toMatchObject({ ok: false });
  expect(scoreContent(c, JSON.stringify({"own_pub_ids":[{"value":"ca-pub-0000000000000001","quote":"<ins data-ad-client=\"ca-pub-0000000000000001\">"}]}))).toMatchObject({ ok: true, score: { correct: true } });
  const counts = {"tp":0,"fp":0,"fn":1,"quoted":0,"unverified":0};
  expect(emptyScore(c)).toEqual({ correct: false, counts });
  expect(Object.keys(emptyScore(c).counts)).toEqual(Object.keys(counts));
});

it('dispatches whois_pre_privacy and retains failure count order', () => {
  const c: WhoisCase = {"id":"case-1","task":"whois_pre_privacy","sensitivity":"fixture","input":{"domain":"a.example","documents":[{"id":"r1","label":"label r1","text":"Other Owner"},{"id":"r2","label":"label r2","text":"Registrant Name: Jane   Roe\nOrganization: Example Quill\nRegistrant Email: Admin@Alpha.EXAMPLE\nContact: admin@alpha.example"},{"id":"r3","label":"label r3","text":"Whois Agent"},{"id":"r4","label":"label r4","text":"REDACTED FOR PRIVACY"}]},"expected":{"records":[{"id":"r1","privacy":"public"},{"id":"r2","privacy":"public"},{"id":"r3","privacy":"hidden"},{"id":"r4","privacy":"hidden"}],"registrant":{"record_id":"r2","name":"Jane   Roe","org":"Example Quill","email":"Admin@Alpha.EXAMPLE"}}};
  expect(buildMessages(c)).toEqual(buildWhoisMessages(c));
  expect(scoreContent(c, '{')).toMatchObject({ ok: false });
  expect(scoreContent(c, JSON.stringify({"records":[{"id":"r1","privacy":"public"},{"id":"r2","privacy":"public"},{"id":"r3","privacy":"hidden"},{"id":"r4","privacy":"hidden"}],"registrant":{"record_id":"r2","name":{"value":"Jane Roe","quote":"Registrant Name: Jane Roe"},"org":{"value":"Example Quill","quote":"Organization: Example Quill"},"email":{"value":"admin@alpha.example","quote":"Contact: admin@alpha.example"}}}))).toMatchObject({ ok: true, score: { correct: true } });
  const counts = {"records":4,"recordsCorrect":0,"fields":3,"fieldsCorrect":0,"quoted":0,"unverified":0};
  expect(emptyScore(c)).toEqual({ correct: false, counts });
  expect(Object.keys(emptyScore(c).counts)).toEqual(Object.keys(counts));
});

it('dispatches privacy_classify and retains failure count order', () => {
  const c: PrivacyCase = {"id":"case-2","task":"privacy_classify","sensitivity":"fixture","input":{"domain":"a.example","documents":[{"id":"r","label":"label r","text":"record"}],"items":[{"id":"i0","field":"field","value":"operator"},{"id":"i1","field":"field","value":"proxy shared name"},{"id":"i2","field":"field","value":"shared address"},{"id":"i3","field":"field","value":"customer no"}]},"expected":{"items":[{"id":"i0","kind":"operator"},{"id":"i1","kind":"proxy_shared"},{"id":"i2","kind":"proxy_shared"},{"id":"i3","kind":"proxy_customer"}]}};
  expect(buildMessages(c)).toEqual(buildPrivacyMessages(c));
  expect(scoreContent(c, '{')).toMatchObject({ ok: false });
  expect(scoreContent(c, JSON.stringify({"items":[{"id":"i0","kind":"operator"},{"id":"i1","kind":"proxy_shared"},{"id":"i2","kind":"proxy_shared"},{"id":"i3","kind":"proxy_customer"}]}))).toMatchObject({ ok: true, score: { correct: true } });
  const counts = {"items":4,"itemsCorrect":0,"nonOperator":3,"falseOperator":0,"customer":1,"customerHit":0};
  expect(emptyScore(c)).toEqual({ correct: false, counts });
  expect(Object.keys(emptyScore(c).counts)).toEqual(Object.keys(counts));
});

it('dispatches parking_classify and retains failure count order', () => {
  const c: ParkingCase = {"id":"case-3","task":"parking_classify","sensitivity":"fixture","input":{"domain":"a.example","site_hint":"catalog","documents":[{"id":"d0","label":"label d0","text":"content"},{"id":"d1","label":"label d1","text":"sponsored links"},{"id":"d2","label":"label d2","text":"domain offered for sale"}]},"expected":{"documents":[{"id":"d0","state":"target_site"},{"id":"d1","state":"parked"},{"id":"d2","state":"for_sale"}]}};
  expect(buildMessages(c)).toEqual(buildParkingMessages(c));
  expect(scoreContent(c, '{')).toMatchObject({ ok: false });
  expect(scoreContent(c, JSON.stringify({"documents":[{"id":"d0","state":"target_site"},{"id":"d1","state":"parked"},{"id":"d2","state":"for_sale"}]}))).toMatchObject({ ok: true, score: { correct: true } });
  const counts = {"docs":3,"docsCorrect":0,"nonTarget":2,"falseTarget":0};
  expect(emptyScore(c)).toEqual({ correct: false, counts });
  expect(Object.keys(emptyScore(c).counts)).toEqual(Object.keys(counts));
});
