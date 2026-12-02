import { expect, it } from 'vitest';
import { scoreContent } from './index.js';
import type { PrivacyCase } from '../cases.js';
import { scorePrivacy, type PrivacyOutput } from './privacy-classify.js';

const c: PrivacyCase = {
  "id": "case-2",
  "task": "privacy_classify",
  "sensitivity": "fixture",
  "input": {
    "domain": "a.example",
    "documents": [
      {
        "id": "r",
        "label": "label r",
        "text": "record"
      }
    ],
    "items": [
      {
        "id": "i0",
        "field": "field",
        "value": "operator"
      },
      {
        "id": "i1",
        "field": "field",
        "value": "proxy shared name"
      },
      {
        "id": "i2",
        "field": "field",
        "value": "shared address"
      },
      {
        "id": "i3",
        "field": "field",
        "value": "customer no"
      }
    ]
  },
  "expected": {
    "items": [
      {
        "id": "i0",
        "kind": "operator"
      },
      {
        "id": "i1",
        "kind": "proxy_shared"
      },
      {
        "id": "i2",
        "kind": "proxy_shared"
      },
      {
        "id": "i3",
        "kind": "proxy_customer"
      }
    ]
  }
};
const answer: PrivacyOutput = {
  "items": [
    {
      "id": "i0",
      "kind": "operator"
    },
    {
      "id": "i1",
      "kind": "proxy_shared"
    },
    {
      "id": "i2",
      "kind": "proxy_shared"
    },
    {
      "id": "i3",
      "kind": "proxy_customer"
    }
  ]
};

it('reports conflicting, duplicate, unknown and missing output IDs before scoring', () => {
  const entries = answer.items;
  for (const invalid of [
    [...entries, { ...entries[0]!, kind: 'redacted' }],
    [...entries, entries[0]!],
    [...entries.slice(1), { ...entries[0]!, id: 'unknown' }],
    entries.slice(1),
  ]) {
    expect(scoreContent(c, JSON.stringify({ ...answer, items: invalid }))).toEqual({
      ok: false, error: '출력 ID 불일치: items',
    });
  }
});

it('scores a fully supported answer', () => {
  expect(scorePrivacy(c, { ...answer, items: answer.items.toReversed() }).correct).toBe(true);
  expect(scorePrivacy(c, answer)).toEqual({ correct: true, counts: {"items":4,"itemsCorrect":4,"nonOperator":3,"falseOperator":0,"customer":1,"customerHit":1} });
});

it('counts false operator assignments and customer misses for complete item lists', () => {
  const items = answer.items.map(item => {
    if (item.id === 'i1') return { ...item, kind: 'operator' as const };
    if (item.id === 'i3') return { ...item, kind: 'proxy_shared' as const };
    return item;
  });
  expect(scorePrivacy(c, { items })).toEqual({ correct: false,
    counts: { items: 4, itemsCorrect: 2, nonOperator: 3, falseOperator: 1, customer: 1, customerHit: 0 } });
});
