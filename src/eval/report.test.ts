import { expect, it } from 'vitest';
import { parseModelsFile } from '../llm/index.js';
import type { EvalResultLine } from './runner.js';
import { buildReport } from './report.js';

const models = parseModelsFile({ models: ['a', 'b'].map(id => ({ id, model: id, baseUrl: 'http://localhost' })) });
const first: EvalResultLine = { runId: 'run', modelId: 'a', caseId: 'w', task: 'whois_pre_privacy', sensitivity: 'fixture',
  outcome: 'correct', counts: { records: 1, recordsCorrect: 1, fields: 3, fieldsCorrect: 3, quoted: 1, unverified: 0 },
  latencyMs: 1000, usage: null, timings: null, error: null, rawContent: null };
const second: EvalResultLine = { ...first, modelId: 'b', caseId: 'p', task: 'parking_classify', outcome: 'wrong',
  counts: { docs: 1, docsCorrect: 0, falseTarget: 1, nonTarget: 1 }, latencyMs: 2000 };
const input = { runId: 'run', casesDir: 'cases', models, lines: [first, second] };
it('renders the complete model comparison in the documented format', () => {
  expect(buildReport(input)).toBe(`# 로컬 LLM 판단 평가 보고서

- 실행: run
- 사례 폴더: cases
- 모델: a, b

## 요약

| 모델 | 과제 | 실행 | 정답 | 사례 정확도 | 형식 오류 | 요청 실패 | 전송 차단 |
|---|---|---|---|---|---|---|---|
| a | whois_pre_privacy | 1 | 1 | 1.000 | 0 | 0 | 0 |
| b | parking_classify | 1 | 0 | 0.000 | 0 | 0 | 0 |

## 속도

| 모델 | 지연 중앙값(초) | 생성 tok/s | 입력 tok/s |
|---|---|---|---|
| a | 1.0 | - | - |
| b | 2.0 | - | - |

## 과제별 지표

### ads_own_pubid

| 모델 | 정밀도 | 재현율 |
|---|---|---|
| a | - | - |
| b | - | - |

### whois_pre_privacy

| 모델 | 기록 정확도 | 등록자 필드 정확도 |
|---|---|---|
| a | 1.000 | 1.000 |
| b | - | - |

### privacy_classify

| 모델 | 항목 정확도 | 거짓 운영자 비율 | 고객 번호 재현율 |
|---|---|---|---|
| a | - | - | - |
| b | - | - | - |

### parking_classify

| 모델 | 문서 정확도 | 거짓 운영 판정 비율 |
|---|---|---|
| a | - | - |
| b | 0.000 | 1.000 |

## 통과 기준

| 모델 | 기준 | 값 | 조건 | 판정 |
|---|---|---|---|---|
| a | 사례 수 (ads_own_pubid) | 0 | ≥ 10 | 미달 |
| a | 사례 수 (whois_pre_privacy) | 1 | ≥ 10 | 미달 |
| a | 사례 수 (privacy_classify) | 0 | ≥ 10 | 미달 |
| a | 사례 수 (parking_classify) | 0 | ≥ 10 | 미달 |
| a | 형식 | 0.000 | ≤ 0.05 | 통과 |
| a | 인용 | 0.000 | ≤ 0.02 | 통과 |
| a | ads 정확도 | - | ≥ 0.80 | 자료 부족 |
| a | ads 정밀도 | - | ≥ 0.90 | 자료 부족 |
| a | whois 기록 | 1.000 | ≥ 0.90 | 통과 |
| a | whois 등록자 | 1.000 | ≥ 0.80 | 통과 |
| a | 대행 항목 | - | ≥ 0.85 | 자료 부족 |
| a | 대행 거짓 운영자 | - | ≤ 0.05 | 자료 부족 |
| a | 대행 고객 번호 | - | ≥ 0.80 | 자료 부족 |
| a | 파킹 문서 | - | ≥ 0.85 | 자료 부족 |
| a | 파킹 거짓 운영 | - | ≤ 0.05 | 자료 부족 |
| a | 속도 | 1.0 | ≤ 300 | 통과 |
| a | 종합 | - | - | 미달 |
| b | 사례 수 (ads_own_pubid) | 0 | ≥ 10 | 미달 |
| b | 사례 수 (whois_pre_privacy) | 0 | ≥ 10 | 미달 |
| b | 사례 수 (privacy_classify) | 0 | ≥ 10 | 미달 |
| b | 사례 수 (parking_classify) | 1 | ≥ 10 | 미달 |
| b | 형식 | 0.000 | ≤ 0.05 | 통과 |
| b | 인용 | - | ≤ 0.02 | 자료 부족 |
| b | ads 정확도 | - | ≥ 0.80 | 자료 부족 |
| b | ads 정밀도 | - | ≥ 0.90 | 자료 부족 |
| b | whois 기록 | - | ≥ 0.90 | 자료 부족 |
| b | whois 등록자 | - | ≥ 0.80 | 자료 부족 |
| b | 대행 항목 | - | ≥ 0.85 | 자료 부족 |
| b | 대행 거짓 운영자 | - | ≤ 0.05 | 자료 부족 |
| b | 대행 고객 번호 | - | ≥ 0.80 | 자료 부족 |
| b | 파킹 문서 | 0.000 | ≥ 0.85 | 미달 |
| b | 파킹 거짓 운영 | 1.000 | ≤ 0.05 | 미달 |
| b | 속도 | 2.0 | ≤ 300 | 통과 |
| b | 종합 | - | - | 미달 |

## 오답 사례

| 모델 | 과제 | 사례 | 결과 | 사유 |
|---|---|---|---|---|
| b | parking_classify | p | 오답 | - |
`);
});
it('escapes table values and formats an empty errors section', () => {
  expect(buildReport({ ...input, lines: [{ ...second, error: 'a|b\r\nc' }] })).toContain('a\\|b c');
  expect(buildReport({ ...input, lines: [first] })).toMatch(/## 오답 사례\n\n없음\n$/);
});
