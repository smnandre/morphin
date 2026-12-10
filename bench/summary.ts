import type { Report } from './bench.ts';

export const timingDecimals = 3;
export const peers = ['morphdom', 'idiomorph'] as const;
export const libraries = ['morphin', ...peers] as const;
export const libraryNames = { morphin: 'Morphin', morphdom: 'Morphdom', idiomorph: 'Idiomorph' };
export const realisticPrefixes = ['catalog/historic/', 'catalog/demo/'] as const;

const timing = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  maximumFractionDigits: timingDecimals,
});

type Library = (typeof libraries)[number];
type Scope = string | readonly string[];

export function compareRuns(reports: Report[]) {
  const first = reports[0];
  if (!first || new Set(reports.map((report) => report.timestamp)).size !== reports.length)
    throw Error('Expected distinct rounds');
  const manifest = (report: Report) =>
    JSON.stringify([
      report.config.fixtureHash,
      report.config.runtimes,
      report.config.shots,
      report.config.input,
      report.versions,
      report.morphin.bundleHash,
      report.environment,
      report.runs.map((run) => [run.runtime, run.version]),
    ]);
  for (const report of reports) {
    if (
      !report.config.matrix ||
      !report.config.shots ||
      report.trace ||
      report.runs.some((run) => run.problem)
    )
      throw Error('Expected completed matrix rounds');
    if (manifest(report) !== manifest(first))
      throw Error(
        'Rounds must use the same fixtures, batch profile, versions, runtime and machine',
      );
  }
  return first.runs.map((runtime, index) => {
    const rounds = reports.map(
      (report) =>
        new Map(report.runs[index].results.map((row) => [row.fixture + '/' + row.library, row])),
    );
    for (const [key, row] of rounds[0]) {
      if (
        row.status === 'pass' &&
        rounds.some((round) => {
          const next = round.get(key);
          return next?.status === 'pass' && next.operationsPerSample !== row.operationsPerSample;
        })
      )
        throw Error(`Batch size changed on ${key}`);
    }
    function score(library: Library, opponents: readonly Library[], prefix: Scope) {
      const prefixes = typeof prefix === 'string' ? [prefix] : prefix;
      const counts = { first: 0, tiedFirst: 0, behind: 0, mixed: 0, unavailable: 0 };
      const engines = [library, ...opponents];
      let paired = 0;
      let logRatios = 0;
      for (const { name } of first.scenarios) {
        if (!prefixes.some((part) => name.startsWith(part))) continue;
        const values = rounds.map((round) =>
          engines.map((engine) => {
            const row = round.get(name + '/' + engine);
            return row?.status === 'pass' ? (row.medianMs ?? NaN) : NaN;
          }),
        );
        if (values.some((round) => round.some((time) => !(time > 0) || !Number.isFinite(time)))) {
          counts.unavailable++;
          continue;
        }
        paired++;
        const decisions = values.map(([current, ...other]) => {
          const best = Math.min(...other);
          logRatios += Math.log(current / best);
          const a = Number(timing.format(current));
          const b = Number(timing.format(best));
          return a < b ? 'first' : a === b ? 'tiedFirst' : 'behind';
        });
        if (decisions.every((decision) => decision === decisions[0])) counts[decisions[0]]++;
        else if (decisions.every((decision) => decision !== 'behind')) counts.tiedFirst++;
        else counts.mixed++;
      }
      return {
        ...counts,
        paired,
        ratio: paired ? Math.exp(logRatios / (paired * rounds.length)) : null,
      };
    }
    function summarize(peer: (typeof peers)[number], prefix: Scope = '') {
      return score('morphin', [peer], prefix);
    }
    function standings(prefix: Scope = '') {
      return libraries.map((library) =>
        score(
          library,
          libraries.filter((peer) => peer !== library),
          prefix,
        ),
      );
    }
    function durations(name: string) {
      return libraries.map((library) =>
        rounds.map((round) => {
          const row = round.get(name + '/' + library);
          return row?.status === 'pass' ? (row.medianMs ?? null) : null;
        }),
      );
    }
    return { runtime: runtime.runtime, summarize, standings, durations };
  });
}
