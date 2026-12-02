import { expect, it } from 'vitest';
import type { AdsCase } from '../cases.js';
import { scoreAds, type AdsOutput } from './ads-own-pubid.js';

const c: AdsCase = {
  "id": "case-0",
  "task": "ads_own_pubid",
  "sensitivity": "fixture",
  "input": {
    "site": "a.example",
    "documents": [
      {
        "id": "sales",
        "label": "label sales",
        "text": "google.com, pub-0000000000000001, DIRECT\ngoogle.com, pub-0000000000000002, DIRECT\ngoogle.com, pub-0000000000000003, DIRECT\ngoogle.com, pub-123, DIRECT"
      },
      {
        "id": "home",
        "label": "label home",
        "text": "<ins data-ad-client=\"ca-pub-0000000000000001\">"
      }
    ]
  },
  "expected": {
    "own_pub_ids": [
      "pub-0000000000000001"
    ]
  }
};
const answer: AdsOutput = {
  "own_pub_ids": [
    {
      "value": "ca-pub-0000000000000001",
      "quote": "<ins data-ad-client=\"ca-pub-0000000000000001\">"
    }
  ]
};

it('scores a fully supported answer', () => {
  expect(scoreAds(c, answer)).toEqual({ correct: true, counts: {"tp":1,"fp":0,"fn":0,"quoted":1,"unverified":0} });
});

it('counts verified seller false positives separately from invalid claims', () => {
  for (const [value, quote, unverified] of [
    ['pub-0000000000000002', 'google.com, pub-0000000000000002, DIRECT', 0], ['pub-123', 'google.com, pub-123, DIRECT', 0],
    ['pub-0000000000000002', 'missing', 1], ['pub-0000000000000002', 'data-ad-client', 1],
  ] as const) {
    expect(scoreAds(c, { own_pub_ids: [...answer.own_pub_ids, { value, quote }] })).toEqual({
      correct: false, counts: { tp: 1, fp: 1, fn: 0, quoted: 2, unverified },
    });
  }
});
it('deduplicates verified IDs, counts quotes independently and scores empty sets', () => {
  const other = { value: 'pub-0000000000000001', quote: 'google.com,\npub-0000000000000001, DIRECT' };
  expect(scoreAds(c, { own_pub_ids: [...answer.own_pub_ids, other] })).toMatchObject({ correct: true, counts: { tp: 1, quoted: 2 } });
  expect(scoreAds(c, { own_pub_ids: [] })).toMatchObject({ correct: false, counts: { fn: 1 } });
  expect(scoreAds({ ...c, expected: { own_pub_ids: [] } }, { own_pub_ids: [] })).toEqual({
    correct: true, counts: { tp: 0, fp: 0, fn: 0, quoted: 0, unverified: 0 },
  });
});
