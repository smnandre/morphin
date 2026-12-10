/**
 * @author Simon André
 * @see https://github.com/smnandre
 */

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import type { Report } from './bench.ts';
import { bundleSizeRows } from './bench-bundle-sizes.ts';
import { libraries, libraryNames, timingDecimals } from './summary.ts';

export function fileHref(from: string, to: string) {
  return relative(dirname(from), to).split(sep).map(encodeURIComponent).join('/');
}

export async function writeMatrixReport(
  report: Report,
  source: string,
  otherRuns: { report: Report; source: string }[] = [],
  options: { output?: string; home?: boolean } = {},
): Promise<string> {
  const runs = [{ report, source }, ...otherRuns].sort(
    (a, b) => a.report.config.shots! - b.report.config.shots!,
  );
  const manifest = (run: Report) =>
    JSON.stringify([
      run.config.fixtureHash,
      run.config.runtimes,
      run.config.input,
      run.versions,
      run.morphin.bundleHash,
      run.environment,
      run.runs.map(({ version }) => version),
    ]);
  const shots = runs.map(({ report }) => report.config.shots);
  const output =
    options.output ??
    (otherRuns.length
      ? resolve(dirname(source), `matrix-${shots.join('-')}-shots.html`)
      : resolve(source.replace(/\.json$/i, '') + '.html'));
  const entries = runs.map(({ report: run, source }, index) => {
    if (!run.config.matrix || !run.config.shots || run.trace)
      throw Error('Expected a timed matrix report');
    if (manifest(run) !== manifest(report))
      throw Error('The timing reports must describe the same matrix and environment');
    return {
      shots: run.config.shots,
      id: index,
      label: `Round ${index + 1} · ${run.config.shots} ${run.config.shots === 1 ? 'batch' : 'batches'}`,
      source: fileHref(output, source),
      runtimes: run.runs.map(
        (runtime) => new Map(runtime.results.map((row) => [`${row.fixture}/${row.library}`, row])),
      ),
    };
  });
  const view = {
    timingDecimals,
    profiles: entries.map(({ id, shots, label, source }) => ({ id, shots, label, source })),
    home: options.home,
    libraries: libraries.map((library) => ({
      name: libraryNames[library],
      version: report.versions[library],
    })),
    bundleSizes: bundleSizeRows(report.bundleSizes),
    runtimes: report.runs.map(({ runtime, version, problem }) => ({ runtime, version, problem })),
    scenarios: report.scenarios.map(({ name, dimensions, updates }) => ({
      name,
      dimensions,
      updates,
      measurements: Object.fromEntries(
        entries.map(({ id, runtimes }) => [
          id,
          runtimes.map((entry) =>
            libraries.map((lib) => {
              const row = entry.get(`${name}/${lib}`);
              return row
                ? {
                    status: row.status,
                    samples: row.samples,
                    problem: row.problem,
                    reuse: row.positionalChecks?.at(-1),
                  }
                : null;
            }),
          ),
        ]),
      ),
    })),
  };
  const template = await readFile(new URL('./bench-matrix-report.html', import.meta.url), 'utf8');
  const payload = JSON.stringify(view).replaceAll('<', '\\u003c');
  await writeFile(
    output,
    template.replace('<!-- MATRIX_DATA -->', () => payload),
    { flag: 'wx' },
  );
  return output;
}
