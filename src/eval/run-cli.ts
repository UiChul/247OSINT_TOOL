import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createLlmClient, ModelConfigError, parseModelsFile, type ModelConfig } from '../llm/index.js';
import { TASK_IDS, loadCaseDir } from './cases.js';
import { formatRunId, OUTCOME_LABELS, runEval } from './runner.js';
import { buildReport } from './report.js';

export interface CliDeps {
  fetch: typeof globalThis.fetch; env: Readonly<Record<string, string | undefined>>; now: () => Date;
  sleep: (ms: number) => Promise<void>; cwd: string; stdout: (line: string) => void; stderr: (line: string) => void;
}
export const USAGE = '사용법: npm run eval -- validate --cases <폴더> | run --cases <폴더> --models <파일> [--model <id>] [--task <task>] [--out <폴더>]';

function parseArgs(argv: readonly string[]) {
  const [command] = argv;
  if (command !== 'validate' && command !== 'run') return;
  const options = new Map<string, string>();
  const selected: string[] = [];
  const allowed = command === 'run' ? ['--cases','--models','--model','--task','--out'] : ['--cases'];
  for (let i = 1; i < argv.length; i += 2) {
    const key = argv[i]!;
    const value = argv[i + 1];
    if (!allowed.includes(key) || !value || value.startsWith('--') || options.has(key)) return;
    if (key === '--model') selected.push(value);
    else options.set(key, value);
  }
  const casesDir = options.get('--cases');
  const modelsFile = options.get('--models');
  const task = options.get('--task');
  if (!casesDir || (command === 'run' && !modelsFile) || (task && !TASK_IDS.some(id => id === task))) return;
  return { command, casesDir, modelsFile, task, selected, out: options.get('--out') ?? 'eval/results' };
}

function readModels(cwd: string, file: string): ModelConfig[] {
  let data: string;
  try { data = readFileSync(resolve(cwd, file), 'utf8'); } catch {
    throw new ModelConfigError('파일을 읽을 수 없다: ' + file);
  }
  let json: unknown;
  try { json = JSON.parse(data.replace(/^\uFEFF/, '')); } catch {
    throw new ModelConfigError('JSON 형식 오류');
  }
  return parseModelsFile(json);
}

export async function runCli(argv: readonly string[], deps: CliDeps): Promise<number> {
  const args = parseArgs(argv);
  if (!args) {
    deps.stderr(USAGE);
    return 2;
  }
  function error(message: string) {
    deps.stderr(message);
    return 1;
  }
  const dir = resolve(deps.cwd, args.casesDir);
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return error('사례 폴더가 없다: ' + args.casesDir);
  const loaded = loadCaseDir(dir);
  if (loaded.errors.length) {
    for (const { file, message } of loaded.errors) deps.stderr('오류 ' + file + ': ' + message);
    const files = new Set(loaded.errors.map(e => e.file));
    return error('사례 ' + loaded.fileCount + '건 중 ' + files.size + '건 오류');
  }
  if (args.command === 'validate') {
    deps.stdout('사례 ' + loaded.fileCount + '건 확인: 문제 없음');
    return 0;
  }

  let models: ModelConfig[];
  try { models = readModels(deps.cwd, args.modelsFile!); } catch (cause) {
    if (cause instanceof ModelConfigError) return error('모델 설정 오류: ' + cause.message);
    throw cause;
  }
  for (const id of args.selected) {
    if (!models.some(m => m.id === id)) return error('모델 설정 오류: 없는 모델 ' + id);
  }
  if (args.selected.length) models = models.filter(m => args.selected.includes(m.id));
  const cases = loaded.cases.filter(c => !args.task || c.case.task === args.task);
  const runId = formatRunId(deps.now());
  const out = resolve(deps.cwd, args.out);
  const runDir = join(out, runId);
  const display = join(args.out, runId);
  mkdirSync(out, { recursive: true });
  try { mkdirSync(runDir); } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'EEXIST') return error('출력 폴더가 이미 있다: ' + display);
    throw cause;
  }
  const resultsPath = join(runDir, 'results.jsonl');
  writeFileSync(resultsPath, '', { flag: 'wx' });
  deps.stdout('실행 ' + runId + ': 모델 ' + models.length + '개 × 사례 ' + cases.length + '건');
  const lines = await runEval({
    models, cases, runId, client: createLlmClient(deps),
    onResult(line, index, total) {
      appendFileSync(resultsPath, JSON.stringify(line) + '\n');
      const elapsed = line.latencyMs === null ? '' : ' ' + (line.latencyMs / 1000).toFixed(1) + '초';
      deps.stdout('[' + index + '/' + total + '] ' + line.modelId + ' ' + line.task + ' ' + line.caseId + ' ' +
        OUTCOME_LABELS[line.outcome] + elapsed);
    },
  });
  writeFileSync(join(runDir, 'report.md'), buildReport({ runId, models, lines, casesDir: args.casesDir }));
  deps.stdout('결과: ' + join(display, 'results.jsonl'));
  deps.stdout('보고서: ' + join(display, 'report.md'));
  return 0;
}
