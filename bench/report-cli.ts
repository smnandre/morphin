import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Report } from './bench.ts';
import { writeMatrixReport } from './bench-report.ts';
import { writeReportSite } from './report-site.ts';

const { values, positionals: sources } = parseArgs({
  allowPositionals: true,
  options: {
    format: { type: 'string', default: 'interactive' },
    out: { type: 'string' },
  },
});
if (!sources.length)
  throw Error(
    'Usage: pnpm bench:report [--format=interactive|site] [--out=PATH] first.json [repeat.json ...]',
  );
const [{ report, source }, ...otherRuns] = await Promise.all(
  sources.map(async (source) => ({
    report: JSON.parse(await readFile(source, 'utf8')) as Report,
    source,
  })),
);
if (values.format === 'site') {
  console.log(
    await writeReportSite(
      [{ report, source }, ...otherRuns],
      resolve(values.out ?? join(dirname(source), 'site')),
    ),
  );
} else {
  if (values.format !== 'interactive') throw Error('Unknown report format');
  console.log(
    await writeMatrixReport(report, source, otherRuns, {
      output: values.out && resolve(values.out),
    }),
  );
}
