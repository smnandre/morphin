import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Report } from './bench.ts';
import {
  compareRuns,
  libraries,
  libraryNames,
  peers,
  realisticPrefixes,
  timingDecimals,
} from './summary.ts';
import { bundleSizeRows } from './bench-bundle-sizes.ts';
import { fileHref, writeMatrixReport } from './bench-report.ts';

const html = (value: string | number) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );
const number = new Intl.NumberFormat('en-US');
const ms = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: timingDecimals,
  maximumFractionDigits: timingDecimals,
});
const engineColumns = Object.values(libraryNames);
const runtimeLabel = (name: string) => (name === 'chromium' ? 'Chromium' : name);

function scenarioTime(times: (number | null)[]) {
  const sorted = times
    .filter((time): time is number => time !== null && time > 0)
    .sort((a, b) => a - b);
  if (!sorted.length || sorted.length !== times.length) return '-';
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  const low = ms.format(sorted[0]);
  const high = ms.format(sorted[sorted.length - 1]);
  return ms.format(median) + (low === high ? '' : `\n${low} to ${high}`);
}

function table(caption: string, columns: string[], rows: (string | number)[][]) {
  return `<div class="scroll" tabindex="0" role="region" aria-label="${html(caption)}"><table><caption>${html(caption)}</caption><thead><tr>${columns.map((column) => `<th scope="col">${html(column)}</th>`).join('')}</tr></thead><tbody>${rows.map(([label, ...cells]) => `<tr><th scope="row">${html(label)}</th>${cells.map((cell) => `<td>${html(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function page(title: string, contents: string) {
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${html(title)} · Morphin</title>
<style>
:root { color: #20201d; background: #f7f6f2; font: 1rem/1.5 system-ui, sans-serif }
body { max-width: 72rem; margin: auto; padding: 1.5rem clamp(1rem, 3vw, 3rem) 4rem }
nav { display: flex; flex-wrap: wrap; gap: .6rem 1rem; margin-block: 0 1.5rem }
a { color: inherit; text-underline-offset: .2em }
h1, h2 { line-height: 1.15 }
section { margin-block: 2rem }
.scroll { max-width: 100%; overflow: auto }
.scroll:focus-visible { outline: 2px solid currentColor; outline-offset: 3px }
table { width: 100%; border-collapse: collapse; background: white; font-variant-numeric: tabular-nums }
caption { text-align: left; padding-block: .4rem; font-weight: 600 }
th, td { white-space: pre-line; overflow-wrap: anywhere; padding: .5rem; border-block-end: 1px solid #e8e7e1; text-align: right }
th:first-child { text-align: left }
thead { background: #eeede7 }
.bar { height: .7rem; display: flex; overflow: hidden; border-radius: .2rem; background: #dedfdb }
.first { background: #8be395 } .tiedFirst { background: #c1eac5 } .mixed { background: #b6c8dd } .behind { background: #af91cd }
</style>
<main><nav aria-label="Performance report"><a href="index.html">Overview</a><a href="scenarios.html">Scenarios</a><a href="method.html">Method</a></nav>
<h1>${html(title)}</h1>
${contents}</main></html>\n`;
}

export async function writeReportSite(entries: { report: Report; source: string }[], out: string) {
  if (entries.length < 2)
    throw Error('The overview needs at least two recorded rounds of the same matrix');
  const stats = compareRuns(entries.map((entry) => entry.report));
  const first = entries[0];
  await mkdir(out, { recursive: true });
  const index = join(out, 'index.html');
  const summarize = (label: string, prefix: string | readonly string[] = '') =>
    stats.map((runtime) => ({
      label: `${runtimeLabel(runtime.runtime)} · ${label}`,
      comparisons: peers.map((peer) => ({ peer, ...runtime.summarize(peer, prefix) })),
      standings: runtime.standings(prefix),
    }));
  const summary = summarize('full selection');
  const includesMatrix = first.report.scenarios.some(({ name }) => name.startsWith('matrix/'));
  const includesCatalog = first.report.scenarios.some(({ name }) => name.startsWith('catalog/'));
  const realistic = first.report.scenarios.filter(({ name }) =>
    realisticPrefixes.some((prefix) => name.startsWith(prefix)),
  );
  const scenarioCount = (scenarios: Report['scenarios']) =>
    new Set(scenarios.map(({ name }) => name.replace(/\/(?:html|dom)$/, ''))).size;
  const scopes = [
    ...(realistic.length ? summarize('realistic scenarios', realisticPrefixes) : []),
    ...(includesMatrix && includesCatalog
      ? summarize('catalog (including microbenchmarks)', 'catalog/')
      : []),
    ...(realistic.length === first.report.scenarios.length ? [] : summary),
  ];
  const firstPlace = ({
    first,
    tiedFirst,
    paired,
  }: ReturnType<(typeof stats)[number]['summarize']>) =>
    `${number.format(first + tiedFirst)} / ${number.format(paired)}`;
  const overview = table(
    'Relative latency and first places across all rounds',
    ['Runtime, workload, and metric', ...engineColumns],
    scopes.flatMap(({ label, comparisons, standings }) => [
      [
        `${label} · relative latency`,
        '1.00×',
        ...comparisons.map(({ ratio }) => (ratio === null ? '-' : `${(1 / ratio).toFixed(2)}×`)),
      ],
      [`${label} · Morphin first or tied vs each peer`, '-', ...comparisons.map(firstPlace)],
      [`${label} · first or tied among all three`, ...standings.map(firstPlace)],
    ]),
  );
  const bars = summary
    .flatMap(({ label, comparisons }) =>
      comparisons.map(
        (row) =>
          `<p>${html(label)} · Morphin vs ${html(libraryNames[row.peer])}<br><small>${number.format(row.first)} first · ${number.format(row.tiedFirst)} tied in at least one round · ${number.format(row.mixed)} mixed · ${number.format(row.behind)} behind · ${number.format(row.unavailable)} unavailable</small></p><div class="bar" aria-hidden="true">${(['first', 'tiedFirst', 'mixed', 'behind', 'unavailable'] as const).map((key) => `<span class="${key}" style="flex-grow:${row[key]}"></span>`).join('')}</div>`,
      ),
    )
    .join('');
  const cases = [
    ['Autocomplete', 'catalog/historic/autocomplete/replace-results/html'],
    ['Multi-field validation', 'catalog/historic/validation/show-errors/html'],
    ['Reverse a 250-row queue', 'catalog/demo/frames/queue-reverse/html'],
    ['Refresh a 120-card inventory', 'catalog/demo/frames/inventory-refresh/html'],
  ];
  const representative = table(
    'Scenario timings in ms · median and range across rounds',
    ['Scenario and runtime', ...engineColumns],
    stats.flatMap((runtime) =>
      cases
        .filter(([, name]) => first.report.scenarios.some((scenario) => scenario.name === name))
        .map(([label, name]) => [
          label + ' / ' + runtimeLabel(runtime.runtime),
          ...runtime.durations(name).map(scenarioTime),
        ]),
    ),
  );
  const sizeRows = bundleSizeRows(first.report.bundleSizes);
  const sizes = sizeRows.length
    ? table(
        'Distributed files in bytes',
        ['Format', ...engineColumns],
        sizeRows.map(({ label, cells }) => [
          label,
          ...cells.map((cell) => {
            if (!cell) return '-';
            const gzip =
              cell.gzipBytes === undefined ? '' : ` · ${number.format(cell.gzipBytes)} B gzip`;
            return `${number.format(cell.bytes)} B${gzip}\n${cell.file}`;
          }),
        ]),
      ) +
      '<p>A dash means the tested package contains no file for that row. jsDelivr can generate minified ESM from the published modules. gzip sizes use <code>gzip -c</code>.</p>'
    : '<p>Bundle size data is unavailable.</p>';
  const sources = entries
    .map(
      ({ source }, i) =>
        `<li><a href="${html(fileHref(join(out, 'method.html'), source))}">Round ${i + 1} data</a> · ${html(entries[i].report.timestamp)} UTC</li>`,
    )
    .join('');
  const method = `<p>Rankings compare the per-round medians after rounding to ${timingDecimals} decimal places in milliseconds. A first place must hold in every round. A tie in any round puts that first place in the tied category. A variant where an engine ranks first in one round and behind in another is mixed. Failed checks, unsupported cases and times below clock resolution are unavailable.</p>
<p>Relative latency is the geometric mean of paired, unrounded latency ratios with Morphin as the 1.00× reference. Lower is better. Each ratio uses the variants validated by both engines in every round. The scenario table shows the median and observed range of the round medians in milliseconds.</p>
<p>${html(first.report.environment.node)} · ${html(first.report.environment.os)} · ${html(first.report.environment.cpu)}</p>
<p>Morphin bundle <code>${html(first.report.morphin.bundleHash)}</code></p>
<p>Fixture hash <code>${html(first.report.config.fixtureHash)}</code></p>
<p>${libraries.map((library) => html(`${libraryNames[library]} ${first.report.versions[library]}`)).join(' · ')}</p><ul>${sources}</ul>`;
  await writeMatrixReport(first.report, first.source, entries.slice(1), {
    output: join(out, 'scenarios.html'),
    home: true,
  });
  await writeFile(
    index,
    page(
      'Morphin benchmark overview',
      `<p>${number.format(scenarioCount(first.report.scenarios))} scenarios · ${number.format(first.report.scenarios.length)} input variants per runtime · ${entries.length} rounds · ${first.report.config.shots} batches per round</p>
${realistic.length ? `<p>${number.format(scenarioCount(realistic))} realistic scenarios · ${number.format(realistic.length)} input variants, drawn from the historical workloads and runnable demos.</p>` : ''}
<section><h2>Morphing time</h2><p>First places include ties at ${timingDecimals} decimal places in milliseconds. Relative latency uses unrounded times.</p>${overview}${bars}</section>
<section><h2>Application scenarios</h2>${representative}</section>
<section><h2>Bundle sizes</h2>${sizes}</section>`,
    ),
    { flag: 'wx' },
  );
  await writeFile(join(out, 'method.html'), page('Method and data', method), { flag: 'wx' });
  return index;
}
