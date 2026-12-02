import { runCli } from './run-cli.js';

process.exitCode = await runCli(process.argv.slice(2), {
  fetch: globalThis.fetch, env: process.env, now: () => new Date(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)), cwd: process.cwd(),
  stdout: (s) => process.stdout.write(s + '\n'), stderr: (s) => process.stderr.write(s + '\n'),
});
