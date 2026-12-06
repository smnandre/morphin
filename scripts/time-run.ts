import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [name, command, ...args] = process.argv.slice(2);
if (!name || !command) throw Error('Usage: time-run.ts label command ...args');
const startedAt = new Date().toISOString();
const start = performance.now();
const directory = resolve('artifacts/run-timings');
await mkdir(directory, { recursive: true });
const file = resolve(directory, startedAt.replace(/[:.]/g, '-') + '-' + name + '.json');
const record = {
  name,
  command,
  args,
  startedAt,
  finishedAt: null,
  durationMs: null,
  status: 'running',
};
await writeFile(file, JSON.stringify(record, null, 2) + '\n');
console.log('RUN START', name, startedAt);
try {
  const child = spawn(command, args, { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => child.kill(signal));
  const code = await new Promise<number>((ok, no) => {
    child.once('error', no);
    child.once('close', (value) => ok(value ?? 1));
  });
  Object.assign(record, { exitCode: code, status: code === 0 ? 'passed' : 'failed' });
  process.exitCode = code;
} catch (error) {
  Object.assign(record, { status: 'failed', error: error.message });
  process.exitCode = 1;
} finally {
  Object.assign(record, {
    finishedAt: new Date().toISOString(),
    durationMs: performance.now() - start,
  });
  await writeFile(file, JSON.stringify(record, null, 2) + '\n');
  console.log(
    'RUN END',
    name,
    record.finishedAt,
    (record.durationMs / 1000).toFixed(3) + 's',
    record.status,
  );
}
