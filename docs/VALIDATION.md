# Validation

The runtime source is extracted unchanged from generic Morphin `68c401d`. Its public API was not derived from the specialized LiveComponent inline engine. The source manifest records all engine/type files.

The standalone repository keeps the core behavior tests, deterministic differential fuzzer, input ownership tests, removal veto tests, form clobbering and native regressions. The old benchmark-report generator test is excluded because its comparator snapshots and reporting pipeline are not part of this minimal library.

Additional package checks cover the one named runtime export, a keyed update using the built module, input cloning/ownership, and TypeScript NodeNext resolution through package exports.

`pnpm test` runs only the JS unit/core tests. `pnpm test:browser` separately runs managed Chromium against the built minified module, including the native fuzzer. No Firefox, WebKit or personal browser profile is used. The runtime has not been changed, so this extraction does not establish a new speedup over previous Morphin, Idiomorph or Morphdom.

## Standalone results — 2 December 2026

| Check | Result |
|---|---|
| JavaScript tests | 183 passed, 8 suites |
| Managed Chromium 158 | 248 regressions and 4800 fuzz cases passed |
| Package exports | One named morph function; no DOM globals needed for import |
| Independent consumer | Packed archive installed offline; ESM import and TypeScript NodeNext passed |
| Source verification | Generic engine unchanged, 10 source/type hashes verified |
| Runtime dependencies | Zero |
| JS module | 12110 bytes |
| gzip9 / Brotli11 | 4841 /4415 bytes |
| Lint / source format | Passed |

The initial unit command auto-discovered the browser runner because of its test-prefixed filename. Discovery is now explicitly limited to test/*.test.mjs; the browser command was then run separately with the required permissions. No engine bug was patched or oracle weakened.

The old benchmark-report generator test is the only original test omitted; it belongs to reporting infrastructure rather than the engine. All core cases are retained. The package consumer checks are additional.

 `pnpm size` measures the actual minified JS file served, including its source-map reference, with gzip9/Brotli11. Types and map are separate distribution files. Development dependencies and tests are excluded from the packed distribution.
