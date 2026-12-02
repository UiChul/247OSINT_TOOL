import { expect, it } from 'vitest';
import { scoreContent } from './index.js';
import type { ParkingCase } from '../cases.js';
import { scoreParking, type ParkingOutput } from './parking-classify.js';

const c: ParkingCase = {
  "id": "case-3",
  "task": "parking_classify",
  "sensitivity": "fixture",
  "input": {
    "domain": "a.example",
    "site_hint": "catalog",
    "documents": [
      {
        "id": "d0",
        "label": "label d0",
        "text": "content"
      },
      {
        "id": "d1",
        "label": "label d1",
        "text": "sponsored links"
      },
      {
        "id": "d2",
        "label": "label d2",
        "text": "domain offered for sale"
      }
    ]
  },
  "expected": {
    "documents": [
      {
        "id": "d0",
        "state": "target_site"
      },
      {
        "id": "d1",
        "state": "parked"
      },
      {
        "id": "d2",
        "state": "for_sale"
      }
    ]
  }
};
const answer: ParkingOutput = {
  "documents": [
    {
      "id": "d0",
      "state": "target_site"
    },
    {
      "id": "d1",
      "state": "parked"
    },
    {
      "id": "d2",
      "state": "for_sale"
    }
  ]
};

it('reports conflicting, duplicate, unknown and missing output IDs before scoring', () => {
  const entries = answer.documents;
  for (const invalid of [
    [...entries, { ...entries[0]!, state: 'parked' }],
    [...entries, entries[0]!],
    [...entries.slice(1), { ...entries[0]!, id: 'unknown' }],
    entries.slice(1),
  ]) {
    expect(scoreContent(c, JSON.stringify({ ...answer, documents: invalid }))).toEqual({
      ok: false, error: '출력 ID 불일치: documents',
    });
  }
});

it('scores a fully supported answer', () => {
  expect(scoreParking(c, { ...answer, documents: answer.documents.toReversed() }).correct).toBe(true);
  expect(scoreParking(c, answer)).toEqual({ correct: true, counts: {"docs":3,"docsCorrect":3,"nonTarget":2,"falseTarget":0} });
});

it('counts false targets when all snapshot ids are present', () => {
  const documents = answer.documents.map(d => d.id === 'd1' ? { ...d, state: 'target_site' as const } : d);
  expect(scoreParking(c, { documents })).toEqual({ correct: false,
    counts: { docs: 3, docsCorrect: 2, nonTarget: 2, falseTarget: 1 } });
  expect(() => scoreParking(c, { documents: [] })).toThrow(/ID/);
});
