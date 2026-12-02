import type { ModelConfig } from '../llm/index.js';
import { TASK_IDS } from './cases.js';
import { computeModelMetrics, evaluateCriteria } from './metrics.js';
import { OUTCOME_LABELS, type EvalResultLine } from './runner.js';

function row(cells: (string | number)[]): string {
  return '| ' + cells.map(value => String(value).replaceAll('|', '\\|').replace(/\r\n|\r|\n/g, ' ')).join(' | ') + ' |';
}
function table(headers: string[], rows: (string | number)[][]): string {
  return [row(headers), '|' + headers.map(() => '---').join('|') + '|', ...rows.map(row)].join('\n');
}
const format = (value: number | null, digits = 3) => value?.toFixed(digits) ?? '-';

export function buildReport({ runId, casesDir, models, lines }: {
  runId: string; casesDir: string; models: readonly ModelConfig[]; lines: readonly EvalResultLine[];
}): string {
  const metrics = models.map(m => computeModelMetrics(m.id, lines));
  const errors = lines.filter(r => r.outcome !== 'correct');
  const sections = [
    '# 로컬 LLM 판단 평가 보고서',
    '- 실행: ' + runId + '\n- 사례 폴더: ' + casesDir + '\n- 모델: ' + models.map(m => m.id).join(', '),
    '## 요약',
    table(['모델','과제','실행','정답','사례 정확도','형식 오류','요청 실패','전송 차단'], metrics.flatMap(m => TASK_IDS.flatMap(id => {
      const t = m.tasks[id];
      return t.total ? [[m.modelId, id, t.executed, t.correct, format(t.accuracy), t.formatError, t.requestFailed, t.blocked]] : [];
    }))),
    '## 속도',
    table(['모델','지연 중앙값(초)','생성 tok/s','입력 tok/s'], metrics.map(m =>
      [m.modelId, format(m.medianLatencySec, 1), format(m.predictedPerSecond, 1), format(m.promptPerSecond, 1)])),
    '## 과제별 지표',
    '### ads_own_pubid',
    table(['모델','정밀도','재현율'], metrics.map(m => [m.modelId, format(m.adsPrecision), format(m.adsRecall)])),
    '### whois_pre_privacy',
    table(['모델','기록 정확도','등록자 필드 정확도'], metrics.map(m => [m.modelId, format(m.whoisRecordAccuracy), format(m.whoisFieldAccuracy)])),
    '### privacy_classify',
    table(['모델','항목 정확도','거짓 운영자 비율','고객 번호 재현율'], metrics.map(m =>
      [m.modelId, format(m.privacyItemAccuracy), format(m.privacyFalseOperatorRate), format(m.privacyCustomerRecall)])),
    '### parking_classify',
    table(['모델','문서 정확도','거짓 운영 판정 비율'], metrics.map(m => [m.modelId, format(m.parkingDocAccuracy), format(m.parkingFalseTargetRate)])),
    '## 통과 기준',
    table(['모델','기준','값','조건','판정'], metrics.flatMap(m => {
      const { criteria, overall } = evaluateCriteria(m);
      return [...criteria.map(c => [m.modelId, c.name, c.valueText, c.condition, c.verdict]), [m.modelId, '종합', '-', '-', overall]];
    })),
    '## 오답 사례',
    errors.length ? table(['모델','과제','사례','결과','사유'], errors.map(r =>
      [r.modelId, r.task, r.caseId, OUTCOME_LABELS[r.outcome], r.error ?? '-'])) : '없음',
  ];
  return sections.join('\n\n') + '\n';
}
