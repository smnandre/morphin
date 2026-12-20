/**
 * @author Simon André
 * @see https://github.com/smnandre
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { setImmediate } from 'node:timers/promises';
import { build } from 'esbuild';
import { measureBundleSizes, type BundleSizes } from './bench-bundle-sizes.ts';
import { fixtures } from './bench-cases.ts';
import { matrixFixtures } from './bench-matrix.ts';
import { realisticPrefixes } from './summary.ts';
import { writeMatrixReport } from './bench-report.ts';
import type { BenchmarkConfig, InputMode, Result } from './bench-suite.ts';

declare const MorphinBenchmark: typeof import('./bench-suite.ts');

const defaultRuntimes = ['jsdom', 'chromium'] as const;
const runtimeNames = [...defaultRuntimes, 'firefox', 'webkit'] as const;
type Runtime = (typeof runtimeNames)[number];
const libraries = ['morphin', 'morphdom', 'idiomorph'] as const;
const headings = ['Morphin', 'Morphdom', 'Idiomorph'];
const runtimeLabels = {
  jsdom: 'jsdom',
  chromium: 'Chromium',
  firefox: 'Firefox',
  webkit: 'WebKit',
};
const outDir = 'artifacts/benchmarks';
const readVersion = async (path: string): Promise<string> =>
  JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8')).version;
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

interface Summary extends Omit<Result, 'htmlChecks'> {
  medianMs?: number;
  minMs?: number;
  maxMs?: number;
  changePercent?: number;
  htmlHashes?: { update: number; expectedSha256: string; actualSha256: string }[];
}

interface Run {
  runtime: Runtime;
  version?: string;
  durationMs: number;
  results: Summary[];
  problem?: string;
}

export interface Report {
  schema: 2;
  timestamp: string;
  config: {
    runtimes: Runtime[];
    input: InputMode | 'both';
    full: boolean;
    matrix?: boolean;
    shots?: number;
    cases: string[];
    fixtureHash: string;
  };
  scenarios: {
    name: string;
    elements: number;
    updates: number;
    dimensions?: Record<string, string | number>;
  }[];
  environment: { node: string; os: string; cpu: string };
  versions: Record<Result['library'], string>;
  morphin: { commit: string; bundleHash: string };
  bundleSizes?: BundleSizes;
  runs: Run[];
  baseline?: string;
  trace?: string;
}

const { values } = parseArgs({
  options: {
    runtime: { type: 'string' },
    input: { type: 'string' },
    case: { type: 'string' },
    full: { type: 'boolean' },
    matrix: { type: 'boolean' },
    realistic: { type: 'boolean' },
    shots: { type: 'string' },
    list: { type: 'boolean' },
    save: { type: 'string' },
    compare: { type: 'string' },
    'idiomorph-dir': { type: 'string' },
    trace: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

function workloads(matrix: boolean) {
  const cases = matrix ? matrixFixtures() : fixtures;
  return cases.filter(({ name }) => {
    if (values.realistic && !realisticPrefixes.some((prefix) => name.startsWith(prefix))) return false;
    return !values.case || name === values.case || name.startsWith(`${values.case}/`);
  });
}

if (values.help) {
  console.log(`Usage: pnpm bench [options]

  Default: run jsdom and Chromium, print a paired table, and save a JSON report.

  --runtime NAME           Run only jsdom, Chromium, Firefox, or WebKit (lowercase)
  --input html|dom|both     Default: html, or both for the matrix
  --case NAME              Run a case or family, or select by prefix, such as changes/wide-100
  --full                   All cases and 15 batches per case
  --matrix                 Cross sizes, matches, keys, attributes, and input modes
  --realistic              Run the historical and demo matrix cases with both input modes
  --shots 1|2|5            Measured batches per case and engine (matrix default: 5)
  --list                   List cases (* = quick suite)
  --save PATH              Choose where to save the JSON report
  --compare PATH           Replay a saved configuration and show deltas
  --idiomorph-dir PATH      Use an installed Idiomorph package, for example from Symfony UX
  --trace                  Save a Chromium rendering trace and report`);
} else if (values.list) {
  for (const fixture of workloads(!!(values.matrix || values.realistic)))
    console.log(`${fixture.quick ? '*' : ' '} ${fixture.name} (${fixture.elements} elements)`);
} else {
  await run();
}

async function run() {
  const idiomorphDir = values['idiomorph-dir'] && resolve(values['idiomorph-dir']);
  const idiomorphVersion = idiomorphDir
    ? JSON.parse(await readFile(join(idiomorphDir, 'package.json'), 'utf8'))
    : null;
  if (idiomorphVersion && (idiomorphVersion.name !== 'idiomorph' || !idiomorphVersion.version))
    throw Error('Expected the directory of an installed Idiomorph package');
  const baseline = values.compare ? await readBaseline(values.compare) : undefined;
  const matrix = values.realistic || values.matrix || baseline?.config.matrix || false;
  const input = values.input ?? baseline?.config.input ?? (matrix ? 'both' : 'html');
  const full = values.full ?? baseline?.config.full ?? false;
  const shots =
    values.shots === undefined
      ? (baseline?.config.shots ?? (matrix ? 5 : undefined))
      : Number(values.shots);
  if (shots !== undefined && ![1, 2, 5].includes(shots)) throw Error('--shots accepts 1, 2, or 5');
  const runtime = runtimeNames.find((name) => name === values.runtime);
  if (values.runtime !== undefined && runtime === undefined)
    throw Error(`Unknown runtime ${values.runtime}`);
  if (input !== 'html' && input !== 'dom' && !(matrix && input === 'both'))
    throw Error(`Unknown input mode ${input}`);
  if (values.trace && ((runtime && runtime !== 'chromium') || values.compare))
    throw Error('--trace uses Chromium and runs independently of --compare');
  const runtimes: Runtime[] = runtime
    ? [runtime]
    : values.trace
      ? ['chromium']
      : (baseline?.config.runtimes ?? [...defaultRuntimes]);
  const selected = workloads(matrix).filter((fixture) => {
    if (fixture.input && input !== 'both' && fixture.input !== input) return false;
    if (values.case) return true;
    if (baseline) return baseline.config.cases.includes(fixture.name);
    return matrix || full || fixture.quick;
  });
  if (selected.length === 0)
    throw Error('No matching case. Use pnpm bench --list to see case names.');

  const timestamp = new Date().toISOString();
  const stamp = timestamp.replace(/[:.]/g, '-');
  const report: Report = {
    schema: 2,
    timestamp,
    config: {
      runtimes,
      input,
      full,
      ...(matrix ? { matrix } : {}),
      ...(shots === undefined ? {} : { shots }),
      cases: selected.map(({ name }) => name),
      fixtureHash: hash(JSON.stringify(selected)),
    },
    scenarios: selected.map(({ name, elements, next, dimensions }) => ({
      name,
      elements,
      updates: next === undefined ? 1 : 2,
      dimensions,
    })),
    environment: {
      node: process.version,
      os: `${platform()} ${release()} ${arch()}`,
      cpu: cpus()[0]?.model ?? 'unknown',
    },
    versions: {
      morphin: await readVersion('../package.json'),
      morphdom: await readVersion('../node_modules/morphdom/package.json'),
      idiomorph: idiomorphVersion?.version ?? await readVersion('../node_modules/idiomorph/package.json'),
    },
    morphin: {
      commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      bundleHash: hash(await readFile(new URL('../dist/morphin.js', import.meta.url))),
    },
    runs: [],
    ...(values.compare ? { baseline: resolve(values.compare) } : {}),
    ...(values.trace ? { trace: resolve(outDir, `trace-${stamp}.json`) } : {}),
  };
  if (baseline) validateComparison(baseline, report);

  const output = resolve(values.save ?? `${outDir}/bench-${stamp}.json`);
  const bundled = await build({
    entryPoints: [fileURLToPath(new URL('./bench-suite.ts', import.meta.url))],
    bundle: true,
    format: 'iife',
    globalName: 'MorphinBenchmark',
    platform: 'browser',
    ...(idiomorphDir && { alias: { idiomorph: join(idiomorphDir, 'dist/idiomorph.esm.js') } }),
    write: false,
  });
  const script = bundled.outputFiles[0].text;

  for (const runtime of runtimes) {
    const previous = baseline?.runs.find((run) => run.runtime === runtime);
    const batchSizes =
      previous &&
      Object.fromEntries(
        previous.results
          .filter((row) => row.samples.length > 0)
          .map((row) => [row.fixture, row.operationsPerSample]),
      );
    const current: Run = { runtime, durationMs: 0, results: [] };
    const started = performance.now();
    if (full || matrix)
      console.log(`Running ${runtimeLabels[runtime]} (${selected.length} scenarios)`);
    try {
      await measure(
        current,
        { fixtures: selected, input: input === 'dom' ? 'dom' : 'html', full, batchSizes, shots },
        script,
        report.trace,
        previous,
      );
    } catch (error) {
      current.problem = error instanceof Error ? error.message : String(error);
    }
    current.durationMs = performance.now() - started;
    report.runs.push(current);
  }

  verifyParity(report);
  if (matrix && !report.trace) report.bundleSizes = await measureBundleSizes(idiomorphDir);
  print(report);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(`Benchmark results: ${output}`);
  if (matrix && !report.trace)
    console.log(`Matrix report: ${await writeMatrixReport(report, output)}`);
  if (report.trace && report.runs.some((run) => !run.problem))
    console.log(`Chromium trace: ${report.trace}`);
  if (
    report.runs.some(
      (run) =>
        run.problem ||
        run.results.some((row) => row.library === 'morphin' && row.status === 'failed'),
    )
  )
    process.exitCode = 1;
}

async function measure(
  run: Run,
  config: BenchmarkConfig,
  script: string,
  trace: string | undefined,
  previous?: Run,
) {
  const groupSize = trace
    ? config.fixtures.length
    : config.shots
      ? 32
      : config.full
        ? 6
        : config.fixtures.length;
  const logEvery = config.shots ? 256 : config.full ? 24 : 0;
  const record = async (version: string, work: () => Result[] | Promise<Result[]>) => {
    run.version = version;
    if (previous && previous.version !== version)
      throw Error(`Baseline ${run.runtime} version differs from this run`);
    run.results = (await work()).map((row) => summarize(row, previous));
  };
  if (run.runtime === 'jsdom') {
    const { JSDOM } = await import('jsdom');
    await record(await readVersion('../node_modules/jsdom/package.json'), async () => {
      const results: Result[] = [];
      for (let start = 0; start < config.fixtures.length; start += groupSize) {
        const group = config.fixtures.slice(start, start + groupSize);
        const dom = new JSDOM('', { runScripts: 'outside-only' });
        try {
          const suite = dom.window.eval(`${script}\nMorphinBenchmark;`) as typeof MorphinBenchmark;
          // Keep the measurement data without retaining the closed window's realm.
          results.push(...structuredClone(suite.benchmark({ ...config, fixtures: group })));
        } finally {
          dom.window.close();
        }
        if (logEvery && start > 0 && start % logEvery === 0) {
          console.log(
            `jsdom: ${Math.min(start + groupSize, config.fixtures.length)}/${config.fixtures.length} scenarios`,
          );
        }
        await setImmediate();
      }
      return results;
    });
    return;
  }

  const playwright = await import('playwright');
  const browser = await playwright[run.runtime].launch();
  try {
    await record(browser.version(), async () => {
      const results: Result[] = [];
      for (let start = 0; start < config.fixtures.length; start += groupSize) {
        const group = config.fixtures.slice(start, start + groupSize);
        const page = await browser.newPage();
        try {
          if (trace) {
            await page.setContent(
              '<style>.bench-root li { padding: 2px 6px; border-bottom: 1px solid #ccc; } .bench-root [aria-invalid] { border-color: #b00; }</style>',
            );
          }
          if (config.shots && run.runtime === 'chromium' && !trace) {
            // Intercept localhost in Playwright. No server or external requests are needed.
            const origin = 'http://localhost:8777/';
            await page.route(origin + '**', (route) =>
              route.fulfill({
                contentType: 'text/html',
                body: '<!doctype html><meta charset="utf-8"><body></body>',
                headers: {
                  'Cross-Origin-Opener-Policy': 'same-origin',
                  'Cross-Origin-Embedder-Policy': 'require-corp',
                },
              }),
            );
            await page.goto(origin);
            if (!(await page.evaluate(() => crossOriginIsolated)))
              throw Error('Expected an isolated Chromium timing page');
          }
          await page.addScriptTag({ content: script });
          if (trace) {
            await mkdir(dirname(trace), { recursive: true });
            await browser.startTracing(page, { path: trace, screenshots: false });
            try {
              return await page.evaluate((config) => MorphinBenchmark.trace(config), config);
            } finally {
              await browser.stopTracing();
            }
          }
          results.push(
            ...(await page.evaluate((config) => MorphinBenchmark.benchmark(config), {
              ...config,
              fixtures: group,
            })),
          );
        } finally {
          await page.close();
        }
        if (logEvery && start > 0 && start % logEvery === 0) {
          console.log(
            `${runtimeLabels[run.runtime]}: ${Math.min(start + groupSize, config.fixtures.length)}/${config.fixtures.length} scenarios`,
          );
        }
      }
      return results;
    });
  } finally {
    await browser.close();
  }
}

async function readBaseline(path: string): Promise<Report> {
  const report = JSON.parse(await readFile(resolve(path), 'utf8')) as Partial<Report> | null;
  if (
    report?.schema !== 2 ||
    !Array.isArray(report.config?.cases) ||
    !Array.isArray(report.config.runtimes) ||
    report.config.runtimes.length === 0 ||
    !report.config.runtimes.every((runtime) => runtimeNames.includes(runtime)) ||
    !report.environment ||
    !Array.isArray(report.runs) ||
    report.trace ||
    report.runs.some((run) => run.problem)
  ) {
    throw Error(
      `Expected a completed timing report from this benchmark version at ${resolve(path)}`,
    );
  }
  return report as Report;
}

function validateComparison(baseline: Report, report: Report) {
  for (const peer of ['morphdom', 'idiomorph'] as const) {
    if (baseline.versions[peer] !== report.versions[peer])
      throw Error(`Baseline ${peer} version differs from this run`);
  }
  for (const key of ['input', 'full', 'matrix', 'shots', 'fixtureHash'] as const) {
    if (baseline.config[key] !== report.config[key])
      throw Error(`Baseline ${key} differs from this run`);
  }
  for (const key of ['node', 'os', 'cpu'] as const) {
    if (baseline.environment[key] !== report.environment[key])
      throw Error(`Baseline ${key} differs from this run`);
  }
  for (const runtime of report.config.runtimes) {
    if (!baseline.runs.some((run) => run.runtime === runtime))
      throw Error(`Baseline has no ${runtime} run`);
  }
}

function summarize(row: Result, previous?: Run): Summary {
  const { htmlChecks, ...result } = row;
  const summary: Summary = result;
  if (htmlChecks) {
    summary.htmlHashes = htmlChecks.map(({ actual, expected }, index) => ({
      update: index + 1,
      expectedSha256: hash(expected),
      actualSha256: hash(actual),
    }));
  }
  if (result.samples.length === 0) return summary;
  const sorted = [...result.samples].sort((a, b) => a - b);
  const medianMs =
    (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  const old = previous?.results.find(
    (prior) => prior.fixture === row.fixture && prior.library === row.library,
  )?.medianMs;
  return {
    ...summary,
    medianMs,
    minMs: sorted[0],
    maxMs: sorted.at(-1),
    ...(old && medianMs ? { changePercent: (medianMs / old - 1) * 100 } : {}),
  };
}

function verifyParity(report: Report) {
  const reference = new Map<string, string>();
  const updates = new Map(report.scenarios.map((scenario) => [scenario.name, scenario.updates]));
  for (const run of report.runs) {
    for (const row of run.results) {
      if (row.status !== 'pass') continue;
      const hashes = row.htmlHashes ?? [];
      const mismatch = hashes.find(({ update, actualSha256, expectedSha256 }) => {
        const key = `${row.fixture}/${update}`;
        const previous = reference.get(key);
        return (
          actualSha256 !== expectedSha256 || (previous !== undefined && actualSha256 !== previous)
        );
      });
      if (mismatch || hashes.length !== updates.get(row.fixture)) {
        row.status = 'failed';
        row.problem = mismatch
          ? `Canonical innerHTML hash differs after update ${mismatch.update}`
          : 'Missing canonical innerHTML hashes';
        row.samples = [];
        delete row.medianMs;
        delete row.minMs;
        delete row.maxMs;
        delete row.changePercent;
        continue;
      }
      for (const { update, actualSha256 } of hashes)
        reference.set(`${row.fixture}/${update}`, actualSha256);
    }
  }
}

function print(report: Report) {
  const { config } = report;
  const versions = libraries.map((name, i) => `${headings[i]} ${report.versions[name]}`).join(', ');
  const runtimeVersions = report.runs
    .map((run) => `${runtimeLabels[run.runtime]} ${run.version ?? 'unavailable'}`)
    .join(' / ');
  console.log(
    `${runtimeVersions} | ${config.input} input | ${report.trace ? 'trace' : config.matrix ? 'matrix' : config.full ? 'full' : 'quick'} | ${versions}`,
  );
  if (config.matrix) {
    console.log(
      `${config.cases.length} scenarios, ${config.shots} measured batches per engine and scenario.`,
    );
    for (const run of report.runs) {
      if (run.problem) {
        console.log(`${runtimeLabels[run.runtime]}: ${run.problem.split('\n')[0]}`);
        continue;
      }
      const failures = run.results.filter((row) => row.status === 'failed');
      console.log(
        `${runtimeLabels[run.runtime]}: ${run.results.filter((row) => row.status === 'pass').length} passed, ${failures.length} failed, ${run.results.filter((row) => row.status === 'unsupported').length} unsupported`,
      );
      for (const row of failures.slice(0, 8))
        console.log(`${row.fixture} / ${row.library}: ${row.problem}`);
    }
    return;
  }
  table(report, (row) => {
    if (!row) return 'error';
    if (row.status === 'unsupported') return 'n/a';
    if (row.status === 'failed') return 'fail';
    if (row.medianMs === undefined) return 'pass';
    return row.medianMs === 0 ? '<clock' : row.medianMs.toFixed(3);
  });
  if (!report.trace) console.log('Median ms per scenario. Sequence rows include both updates.');
  if (report.baseline) {
    console.log(
      `Change vs saved report (${report.baseline}). Positive percentages mean longer durations.`,
    );
    table(report, (row) =>
      row?.changePercent === undefined ? '-' : `${row.changePercent.toFixed(1)}%`,
    );
  }
  for (const run of report.runs) {
    if (run.problem) console.log(`${runtimeLabels[run.runtime]}: ${run.problem.split('\n')[0]}`);
    for (const row of run.results) {
      if (row.status === 'failed')
        console.log(
          `${runtimeLabels[run.runtime]} / ${row.fixture} / ${row.library}: ${row.problem}`,
        );
    }
  }
  if (report.runs.some((run) => run.results.some((row) => row.status === 'unsupported'))) {
    console.log('n/a: Idiomorph matches by ID and has no custom data-key option.');
  }
}

function table(report: Report, cell: (row: Summary | undefined) => string) {
  const nameWidth = Math.max(8, ...report.config.cases.map((name) => name.length));
  const column = 9;
  const groupWidth = column * libraries.length + 3 * (libraries.length - 1);
  const center = (value: string, width: number) =>
    value.padStart(Math.floor((width + value.length) / 2)).padEnd(width);
  const row = (name: string, groups: string[]) =>
    `${name.padEnd(nameWidth)} | ${groups.join(' | ')}`;
  const headers = headings.map((title) => title.padStart(column)).join(' | ');
  const rule = libraries.map(() => '-'.repeat(column)).join('-+-');
  const data = report.runs.map(
    (run) => new Map(run.results.map((entry) => [`${entry.fixture}/${entry.library}`, entry])),
  );
  const lines = [
    row(
      '',
      report.runs.map(({ runtime }) => center(`${runtimeLabels[runtime]} runs`, groupWidth)),
    ),
    row(
      'Scenario',
      report.runs.map(() => headers),
    ),
    `${'-'.repeat(nameWidth)}-+-${report.runs.map(() => rule).join('-+-')}`,
    ...report.config.cases.map((name) =>
      row(
        name,
        data.map((group) =>
          libraries.map((lib) => cell(group.get(`${name}/${lib}`)).padStart(column)).join(' | '),
        ),
      ),
    ),
  ];
  console.log(lines.join('\n'));
}
