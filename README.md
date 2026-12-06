# Morphin

A dependency-free **ES module for DOM morphing**, with TypeScript declarations and one runtime export: `morph()`.

## Use

Install from the private repository using your GitHub credentials:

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

Keep the returned root: its type may change. Unique `id` values retain element identity; use `key: 'data-key'` or a key function for another identity scheme. Incoming content can be HTML, a DOM node, a fragment or an iterable of nodes. Caller-owned DOM is preserved unless you explicitly pass `consumeInput: true`.

## Preserve client state

```js
const active = document.activeElement;
root = morph(root, nextHtml, {
  keepValue: (field) => field === active,
  skip: '[data-client-owned]',
});
```

Keep request ordering, component lifecycle and dirty-field tracking in your application. HTML must be trusted or sanitized by the caller. See the [API reference](docs/API.md) for all options and hook boundaries.

## Build and validate

Requires Node ≥22.18 and pnpm 11.25.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm test:types
pnpm check
pnpm verify
pnpm lint
pnpm format:check
pnpm size
```

CI tests the built module in managed Chromium, Firefox and WebKit, with and without atomic moves. Locally, select managed Chromium:

```sh
pnpm exec playwright install chromium
MORPHIN_BROWSERS=chromium pnpm test:browser
```

Moves use `moveBefore()` when available, otherwise `insertBefore()` and focus restoration. The fallback can interrupt iframe, animation or custom-element lifecycle state.

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an existing managed installation. `MORPHIN_FUZZ_RUNS` adjusts deterministic fuzz seeds. Commands record start, end and duration under ignored `artifacts/run-timings/`.

The ESM build, source map and declarations are in `dist/`. Tests and development dependencies are excluded from the package. `private: true` prevents npm publication. [MIT license](LICENSE).
