import { expect, it } from 'vitest';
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

it('scores a fully supported answer', () => {
  expect(scorePrivacy(c, answer)).toEqual({ correct: true, counts: {"items":4,"itemsCorrect":4,"nonOperator":3,"falseOperator":0,"customer":1,"customerHit":1} });
});

it('counts false operator assignments, customer misses and only the first matched id', () => {
  const items = [{ id: 'unused', kind: 'registrar' as const }, { id: 'i1', kind: 'operator' as const },
    { id: 'i3', kind: 'proxy_shared' as const }, ...answer.items];
  expect(scorePrivacy(c, { items })).toEqual({ correct: false,
    counts: { items: 4, itemsCorrect: 2, nonOperator: 3, falseOperator: 1, customer: 1, customerHit: 0 } });
});
