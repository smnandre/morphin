# Contributing

Requires Node 22.18 or later and pnpm 11.25 (through Corepack).

```sh
corepack enable
pnpm install --frozen-lockfile
```

## Build and check

```sh
pnpm build          # dist/: ESM bundle, source map, declarations
pnpm test           # unit tests and deterministic fuzz seeds (jsdom)
pnpm test:types     # strict TypeScript consumer
pnpm check          # dist files parse and match package exports
pnpm verify         # private package, no runtime dependencies, one export
pnpm lint
pnpm format:check
pnpm size           # bundle size, written to artifacts/size.json
```

Commit `dist/` with every engine change. CI rebuilds it and fails on any difference.

## Browser tests

CI runs the built module in Chromium, Firefox and WebKit, with and without `moveBefore()`. To run Chromium locally:

```sh
pnpm exec playwright install chromium
MORPHIN_BROWSERS=chromium pnpm test:browser
```

- `MORPHIN_DISABLE_MOVE_BEFORE=1` tests the `insertBefore()` fallback.
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE` uses an existing Chromium install.
- `MORPHIN_FUZZ_RUNS` sets the number of fuzz seeds.

Each command records its start, end and duration in `artifacts/run-timings/` (ignored by Git).
