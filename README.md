# Morphin

A small, dependency-free **ES module for DOM morphing**. One runtime export, `morph()`, with TypeScript declarations. No Symfony, Stimulus, network client or application lifecycle is bundled.

This private repository packages the validated generic Morphin engine, not the LiveComponent-specific inline variant. Frameworks keep their own integration policy outside the library.

## Use

Install from this private Git repository using your GitHub credentials, or add a local checkout:

```sh
pnpm add git+ssh://git@github.com/smnandre/morphin.git
```

```js
import { morph } from '@smnandre/morphin';

let root = document.querySelector('#cart');
root = morph(root, '<section id="cart"><p>Three items</p></section>');

// Keep the root and its attributes; update only its children.
morph(root, '<p>Four items</p>', { contentOnly: true });
```

Always use the returned root if replacement is possible. Elements use unique `id` values for identity by default. To use your own keys:

```js
morph(list, nextRows, { contentOnly: true, key: 'data-key' });
```

Incoming data can be HTML, a DOM node, a fragment or an iterable of nodes. Caller-owned DOM is preserved by default. Pass `consumeInput: true` only when that incoming DOM is disposable and may be transferred into the live tree.

## Integrate in another package

```js
const active = document.activeElement;
root = morph(root, nextHtml, {
  keepValue: (field) => field === active,
  skip: '[data-client-owned]',
  beforeUpdate(current, incoming) {
    if (isManagedByAnotherPackage(current)) return false;
  },
});
```

`isManagedByAnotherPackage` is your integration policy. The library does not own your components, requests or event system. [API and defaults](docs/API.md) · [integration contracts](docs/INTEGRATION.md).

HTML must be trusted or sanitized by the caller; morphing is not HTML sanitization.

## Build and validate

Node >=22.18, pnpm11.25:

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm test:types
pnpm check
pnpm verify
pnpm size
```

`dist/morphin.js` is the minified ESM build; its map and declarations are included. No CommonJS or global-script build is shipped. `private: true` prevents npm publication; GitHub visibility is private separately.

Native checks exercise the shipped bundle in **managed Chromium only**:

```sh
pnpm exec playwright install chromium
pnpm test:browser
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an existing managed test installation. `MORPHIN_FUZZ_RUNS` adjusts fuzz seeds; test commands record start/end/duration/status under ignored `artifacts/run-timings/`.

## Scope and provenance

The engine is preserved from `smnandre/morphin-dev`, commit `68c401d2ad722c7f093f3ec3d2d0d5e7545849c1`. The package has one runtime entry, no runtime dependencies, and no comparator libraries or old benchmark reports. Tests and development tools are not in the packed distribution.

[Validation and size](docs/VALIDATION.md) · [source hashes](docs/provenance.json) · [MIT license](LICENSE).
