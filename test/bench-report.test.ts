import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import type { Report } from '../bench/bench.ts';
import { bundleSizeRows } from '../bench/bench-bundle-sizes.ts';
import { writeMatrixReport } from '../bench/bench-report.ts';
import { compareRuns } from '../bench/summary.ts';

const variants = ['win', 'tie', 'mixed', 'loss', 'unavailable'];

it('compares raw libraries and ESM builds by engine, including unavailable minified modules', () => {
  const rows = bundleSizeRows([
    { library: 'morphin', variant: 'ESM minifié', file: 'morphin.js', bytes: 15, gzipBytes: 6 },
    { library: 'morphdom', variant: 'ESM', file: 'morphdom-esm.js', bytes: 28, gzipBytes: 7 },
    { library: 'morphdom', variant: 'CommonJS', file: 'morphdom.js', bytes: 29, gzipBytes: 7 },
    {
      library: 'morphdom',
      variant: 'UMD minifié',
      file: 'morphdom-umd.min.js',
      bytes: 12,
      gzipBytes: 3,
    },
    {
      library: 'idiomorph',
      variant: 'Script classique',
      file: 'idiomorph.js',
      bytes: 53,
      gzipBytes: 13,
    },
  ]);
  assert.deepEqual(
    rows.map((row) => [row.label, ...row.cells.map((cell) => cell?.bytes ?? null)]),
    [
      ['Raw library (unminified)', null, 29, 53],
      ['Unminified ESM module', null, 28, null],
      ['Minified ESM module', 15, null, null],
      ['Minified ESM module (gzip)', 6, null, null],
    ],
  );
});

function round(timestamp: string, values: number[]) {
  const report: Report = {
    schema: 2,
    timestamp,
    config: {
      runtimes: ['chromium'],
      input: 'html',
      full: false,
      matrix: true,
      shots: 5,
      cases: variants,
      fixtureHash: 'fixed',
    },
    scenarios: variants.map((name) => ({ name, elements: 1, updates: 1 })),
    environment: { node: '22', cpu: 'test', os: 'test' },
    versions: { morphin: '1', morphdom: '1', idiomorph: '1' },
    morphin: { commit: 'test', bundleHash: 'test' },
    runs: [{ runtime: 'chromium', version: 'test', durationMs: 1, results: [] }],
  };
  for (const [index, fixture] of variants.entries()) {
    const medianMs = values[index];
    report.runs[0].results.push(
      {
        fixture,
        library: 'morphin',
        status: 'pass',
        medianMs,
        operationsPerSample: 8,
        samples: Array(5).fill(medianMs),
      },
      {
        fixture,
        library: 'morphdom',
        status: fixture === 'unavailable' ? 'failed' : 'pass',
        medianMs: 0.1,
        operationsPerSample: 8,
        samples: Array(5).fill(0.1),
      },
      {
        fixture,
        library: 'idiomorph',
        status: 'pass',
        medianMs: 0.2,
        operationsPerSample: 8,
        samples: Array(5).fill(0.2),
      },
    );
  }
  return report;
}

it('counts first places and rounded ties across rounds while keeping raw latency ratios', () => {
  const [results] = compareRuns([
    round('a', [0.07, 0.1004, 0.07, 0.0996, 0.01]),
    round('b', [0.08, 0.0996, 0.12, 0.09, 0.01]),
  ]);
  const { ratio, ...counts } = results.summarize('morphdom');
  assert.deepEqual(counts, {
    first: 1,
    tiedFirst: 2,
    behind: 0,
    mixed: 1,
    unavailable: 1,
    paired: 4,
  });
  assert.ok(ratio! > 0 && ratio! < 1);
  const [morphin, morphdom, idiomorph] = results.standings();
  assert.deepEqual(
    [morphin, morphdom, idiomorph].map((row) => row.first + row.tiedFirst),
    [3, 1, 0],
  );
  const { ratio: selectedRatio, ...selection } = results.summarize('morphdom', ['win', 'tie']);
  assert.deepEqual(selection, {
    first: 1,
    tiedFirst: 1,
    behind: 0,
    mixed: 0,
    unavailable: 0,
    paired: 2,
  });
  assert.ok(selectedRatio! > 0);
});

it('renders individual rounds with the same shot count and links to their raw data', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'morphin-report-test-'));
  try {
    const report = round('a', [0.07, 0.1004, 0.07, 0.14, 0.01]);
    const repeat = round('b', [0.08, 0.0996, 0.12, 0.14, 0.01]);
    const output = await writeMatrixReport(report, join(folder, 'one.json'), [
      { report: repeat, source: join(folder, 'two.json') },
    ]);
    const { window } = new JSDOM(await readFile(output, 'utf8'), { runScripts: 'dangerously' });
    try {
      const { document } = window;
      const select = document.querySelector<HTMLSelectElement>('#shots')!;
      assert.equal(select.options.length, 2);
      assert.equal(document.documentElement.lang, 'en');
      const headings = [...document.querySelectorAll('#scenario-table thead tr:last-child th')];
      assert.deepEqual(
        headings.map((heading) => heading.textContent),
        ['Morphin', 'Morphdom', 'Idiomorph'],
      );
      assert.equal(document.querySelectorAll('#scenario-table tbody tr').length, variants.length);
      assert.equal(
        document.querySelectorAll('#scenario-table tr:nth-child(2) .tied-first').length,
        2,
      );
      select.value = '1';
      select.dispatchEvent(new window.Event('input', { bubbles: true }));
      assert.equal(document.querySelector('#raw').getAttribute('href'), 'two.json');
    } finally {
      window.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it('rejects repeated data with a different batch size or peer version', () => {
  const first = round('a', [0.07, 0.097, 0.07, 0.14, 0.01]);
  const repeat = round('b', [0.08, 0.097, 0.12, 0.14, 0.01]);
  repeat.runs[0].results[0].operationsPerSample++;
  assert.throws(() => compareRuns([first, repeat]), /Batch size changed/);
  repeat.versions.idiomorph = '2';
  assert.throws(() => compareRuns([first, repeat]), /same fixtures, batch profile, versions/);
});
