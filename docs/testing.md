# Testing Morphin

## Run checks

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm test:types
pnpm typecheck
pnpm format:check
pnpm check
pnpm verify
pnpm size
```

`pnpm test` runs the Node.js suites with jsdom.

For local browser tests, install Chromium, Firefox and WebKit with `pnpm exec playwright install` and run `pnpm test:browser` against the built engine. Set `MORPHIN_DISABLE_MOVE_BEFORE=1` to exercise the DOM move fallback. Use `pnpm test:demos` to check the interactive workflows in Chromium.

## Coverage map

| Contract | Primary tests | What they check |
| --- | --- | --- |
| Root, input, and `contentOnly` | [core](../test/core.test.ts) | Resulting root, input shape, fragments, and unchanged wrapper attributes |
| Keys and moves | [identity](../test/identity.test.ts), [reconciliation](../test/reconciliation.test.ts) | Object identity, minimum moves, cross-parent claims, and incompatible replacements |
| Controls, focus, and ownership | [forms](../test/forms.test.ts) | Live values, selections, focus restoration, and copying or consuming incoming nodes |
| Opaque content and hooks | [policies](../test/policies.test.ts) | Descendant isolation, retained nodes, vetoes, and callback order |
| Attribute policies and insertion | [attributes](../test/attributes.test.ts), [beforeAdd](../test/before-add.test.ts) | Protected names, SVG namespaces, form values, insertion vetoes and keyed moves |
| Opt-in islands | [islands](../test/islands.test.ts), [shared scenarios](../test/scenarios.ts) | Boundary-local keys, marker symmetry, duplicates, form state and disabled discovery |
| DOM and namespaces | [DOM](../test/dom.test.ts), [shared scenarios](../test/scenarios.ts) | Form property aliases, SVG, template contents, and synchronous custom-element callbacks |
| Public package and declarations | [package](../test/package.test.ts), [types](../test/types.ts) | ESM export, built behavior, public options and compile-time errors |
| Documented examples | [recipes](../test/examples.test.ts), [demo flows](../scripts/test-demos.ts) | Usage from the README and browser interaction through server responses and Turbo Frames |
| Randomized differential tests | [fuzzer](../test/fuzz.ts) | DOM equality against the target, keyed identity, and form state across generated inputs |
| Benchmark integrity | [fixtures](../test/bench-fixtures.test.ts), [report](../test/bench-report.test.ts) | Fixture shapes and the interpretation of repeated timing results |

For a focused check, run `node scripts/time-run.ts forms node --test test/forms.test.ts`. The usual test scripts already log their start, end and duration through the same wrapper. `pnpm test:coverage` measures the Node.js suites.

## Engine changes

Rebuild `dist/` after changing the engine. Include the rebuilt bundle and declarations with the change, and check that a second build produces the same files. Keep source-map paths independent of the build machine.

Run more deterministic fuzz seeds and verify the shipped bundle in Chromium.

```sh
MORPHIN_FUZZ_RUNS=1200 pnpm test
MORPHIN_FUZZ_RUNS=1200 MORPHIN_BROWSERS=chromium pnpm test:browser
```

A fuzz failure includes the seed and inputs. Move the smallest reproducer into the test file that owns the public contract. Use a shared scenario when it should run against both source and bundle in native browsers. Assert node identity and live form properties independently of the final HTML when they matter.

## Performance changes

Start in jsdom before measuring in Chromium. Repeat the same workload on both revisions with the same batch sizes and verify the final DOM and any required node identity or live form state. [Benchmark guide](benchmarks.md)
