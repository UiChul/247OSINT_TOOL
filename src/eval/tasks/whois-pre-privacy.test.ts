import { expect, it } from 'vitest';
import type { WhoisCase } from '../cases.js';
import { scoreWhois, type WhoisOutput } from './whois-pre-privacy.js';

const c: WhoisCase = {
  "id": "case-1",
  "task": "whois_pre_privacy",
  "sensitivity": "fixture",
  "input": {
    "domain": "a.example",
    "documents": [
      {
        "id": "r1",
        "label": "label r1",
        "text": "Other Owner"
      },
      {
        "id": "r2",
        "label": "label r2",
        "text": "Registrant Name: Jane   Roe\nOrganization: Example Quill\nRegistrant Email: Admin@Alpha.EXAMPLE\nContact: admin@alpha.example"
      },
      {
        "id": "r3",
        "label": "label r3",
        "text": "Whois Agent"
      },
      {
        "id": "r4",
        "label": "label r4",
        "text": "REDACTED FOR PRIVACY"
      }
    ]
  },
  "expected": {
    "records": [
      {
        "id": "r1",
        "privacy": "public"
      },
      {
        "id": "r2",
        "privacy": "public"
      },
      {
        "id": "r3",
        "privacy": "hidden"
      },
      {
        "id": "r4",
        "privacy": "hidden"
      }
    ],
    "registrant": {
      "record_id": "r2",
      "name": "Jane   Roe",
      "org": "Example Quill",
      "email": "Admin@Alpha.EXAMPLE"
    }
  }
};
const answer: WhoisOutput = {
  "records": [
    {
      "id": "r1",
      "privacy": "public"
    },
    {
      "id": "r2",
      "privacy": "public"
    },
    {
      "id": "r3",
      "privacy": "hidden"
    },
    {
      "id": "r4",
      "privacy": "hidden"
    }
  ],
  "registrant": {
    "record_id": "r2",
    "name": {
      "value": "Jane Roe",
      "quote": "Registrant Name: Jane Roe"
    },
    "org": {
      "value": "Example Quill",
      "quote": "Organization: Example Quill"
    },
    "email": {
      "value": "admin@alpha.example",
      "quote": "Contact: admin@alpha.example"
    }
  }
};

it('scores a fully supported answer', () => {
  expect(scoreWhois(c, answer)).toEqual({ correct: true, counts: {"records":4,"recordsCorrect":4,"fields":3,"fieldsCorrect":3,"quoted":3,"unverified":0} });
});

it.each(['r1', null, 'missing'])('checks values against the chosen record %s', record_id => {
  expect(scoreWhois(c, { ...answer, registrant: { ...answer.registrant, record_id } })).toMatchObject({
    correct: false, counts: { recordsCorrect: 4, fieldsCorrect: 0, quoted: 3, unverified: 3 },
  });
});
it('uses the first output per id and counts a missing record as wrong', () => {
  const records = [{ id: 'r1', privacy: 'hidden' as const }, ...answer.records];
  expect(scoreWhois(c, { ...answer, records })).toMatchObject({ correct: false, counts: { recordsCorrect: 3 } });
  expect(scoreWhois(c, { ...answer, records: records.slice(2) })).toMatchObject({ correct: false, counts: { recordsCorrect: 3 } });
});
it('scores null fields including all-hidden histories', () => {
  const records = c.expected.records.map(r => ({ ...r, privacy: 'hidden' as const }));
  const registrant = { record_id: null, name: null, org: null, email: null };
  expect(scoreWhois({ ...c, expected: { records, registrant } }, { records, registrant }))
    .toMatchObject({ correct: true, counts: { fieldsCorrect: 3, quoted: 0 } });
  expect(scoreWhois({ ...c, expected: { ...c.expected, registrant: { ...c.expected.registrant, org: null } } }, answer))
    .toMatchObject({ correct: false, counts: { fieldsCorrect: 2, quoted: 3 } });
});
