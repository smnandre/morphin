# Benchmarks

The runner compares the built Morphin bundle with Morphdom and Idiomorph on the same fixtures.

## Run

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm bench --runtime=jsdom
```

Start in jsdom when tuning the engine. Install Chromium with `pnpm exec playwright install chromium`, then run `pnpm bench` to measure both runtimes. Use `--list` to find workloads, `--case=historic` to filter by prefix, and `--help` for all options. Each run prints a table and saves JSON under `artifacts/benchmarks/` by default.

## Run realistic workloads

```sh
pnpm bench --realistic --runtime=chromium
pnpm bench --realistic --list
```

Use `--input=dom` or `--input=html` for one input mode. Add `--case=catalog/demo` to select the demo fixtures. For all 180 catalog variants, use `pnpm bench --matrix --case=catalog --runtime=chromium`.

The lockfile pins the comparison builds. Check [morphdom](https://www.npmjs.com/package/morphdom) and [Idiomorph](https://www.npmjs.com/package/idiomorph) with `npm view morphdom version` and `npm view idiomorph version` before updating the recorded results. The optional Symfony UX override can resolve an older version.

## Repeat a matrix run

```sh
out=artifacts/benchmarks/comparison
pnpm bench --matrix --runtime=chromium --shots=5 --save="$out/round-1.json"
pnpm bench --compare="$out/round-1.json" --save="$out/round-2.json"
pnpm bench:report --format=site --out="$out/site" "$out/round-1.json" "$out/round-2.json"
```

`--compare` replays the saved fixture configuration and batch sizes. Keep the machine, runtimes and peer versions fixed. For an A/B comparison of an engine change, rebuild between the baseline and the replay and repeat the measurements before drawing conclusions.

To use the Idiomorph installed in a Symfony UX checkout, pass `--idiomorph-dir=/path/to/symfony-ux/node_modules/idiomorph` to both benchmark commands. The report site includes an overview, scenario timings and the measurement method. Use `--format=interactive --out=details.html` for a single HTML file.

## Workloads

- The **realistic set** combines 12 historical workloads and 8 fixtures derived from the demos. They cover autocomplete, selection changes, form validation, form collections, and dashboard or frame updates. Each runs with HTML and prepared DOM input, for 40 variants per runtime. [Interactive demos](demos.md)
- The **full matrix** covers 690 scenarios and 1,380 input variants per runtime. It includes the realistic cases, 70 targeted microbenchmarks, and 600 synthetic scenarios that vary tree shape, matching, keys, attributes, and edits. [Fixture definitions](../bench/bench-matrix.ts)

## Measurement

- HTML input includes each library’s parsing cost. DOM input uses fresh pre-parsed nodes. Timing covers the morph call. Fixture preparation and correctness checks happen outside the timed interval.
- The runner checks the final DOM against independent expected markup. It also checks retained identity and live form state where the workload requires them. The report includes only passing pairs when calculating relative latency.
- Relative latency is the geometric mean of ratios between paired, unrounded times, with Morphin set to 1.00×. Lower values mean less elapsed time. A variant counts as a first place if Morphin ranks first or ties in every round after rounding medians to 0.001 ms.

## Recorded comparison

Measured on 2026-12-20 with an Apple M5, Chromium 158.0.8127.18 and Morphin bundle `eda3ce3ef51d`. Two full matrix rounds used five batches per variant and engine. The realistic rows below are subsets of those same runs.

| Chromium workload | Morphin | morphdom 2.7.8 | Idiomorph 0.8.0 |
| --- | ---: | ---: | ---: |
| Realistic, both inputs | 1.00× | 1.47× | 2.26× |
| Realistic, HTML | 1.00× | 1.24× | 1.61× |
| Realistic, prepared DOM | 1.00× | 1.75× | 3.17× |
| Full matrix | 1.00× | 1.31× | 2.59× |

All three passed the 40 realistic variants. Across 1,380 variants in each round, Morphin passed all checks. The morphdom adapter failed two textarea validation checks. Idiomorph lacks custom key support for four variants. Two additional variants had a zero median in at least one round. The report uses positive paired medians for 1,376 comparisons with morphdom and 1,374 with Idiomorph.

These examples show the median of the two round medians in milliseconds.

| Chromium scenario (HTML input, ms) | Morphin | morphdom | Idiomorph |
| --- | ---: | ---: | ---: |
| Show errors on multiple form fields | 0.0875 | 0.0875 | 0.1350 |
| Reverse a 250-row queue | 3.4700 | 4.8925 | 6.5050 |

## Bundle sizes

The report compares the raw library, unminified ESM, minified ESM, and gzip size of minified ESM. A dash marks a format absent from that package. Gzip sizes use `gzip -c`, as in Symfony UX CI.

To reproduce the Symfony UX build of Morphin, create an isolated ESM package with `src/*.ts`, extend Symfony UX’s `tsconfig.package.json` with `include` set to `src/**/*.ts`, and add a `src/morphin_controller.ts` entry that re-exports `morph`. Run the Symfony UX 3.x `bin/build_package.ts` with `.` from that package, then compress the output with `gzip -c`.
