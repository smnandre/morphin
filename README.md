# Morphin

![Morphin moves b and its children ahead of a, adds class="ready" to c, removes checked from d, inserts e as a child of b, and removes the last node f.](docs/images/morph.svg)

Morphin updates an existing DOM tree from server-rendered HTML or DOM nodes. Its single `morph()` function is an ES module with TypeScript declarations and zero runtime dependencies.

Morphin supports partial updates such as autocomplete and form validation. A skipped widget can expose individual keyed descendants for updates while retaining its other content.

## Features

- **Node identity.** Stable keys let existing nodes move between siblings or parents and retain their listeners. Compatible unkeyed siblings match in order.
- **HTML and DOM input.** Update a whole root or just its children. Pass HTML, a DOM node, a fragment, or an iterable of nodes.
- **Forms and focus.** Apply incoming form state, preserve selected live values, and restore focus and text selection when possible.
- **Client-owned content.** Preserve widgets or their children, keep nodes missing from the response, or request a fresh subtree. Synchronous hooks can veto direct insertions, updates and removals.
- **Browser support.** Targets [Baseline 2025](https://web.dev/baseline). Native `moveBefore()` preserves state such as iframe contents during moves where available. With the `insertBefore()` fallback, a moved iframe or animation can restart.

## Install

Install directly from GitHub. Development and Node.js tooling require Node.js 22.18 or later.

```sh
pnpm add git+https://github.com/smnandre/morphin.git
```

```js
import { morph } from '@smnandre/morphin';
```

## Usage

### `morph()`

```ts
morph(current: Node, incoming: MorphInput | null, options?: MorphOptions): Node
```

Pass the current root and the desired result. Keep the return value if the root can be replaced.

```js
let cart = document.querySelector('#cart');
cart = morph(cart, '<aside id="cart">3 items</aside>');
```

Whole-root updates expect exactly one incoming node after surrounding whitespace is ignored. Use `contentOnly` for a response containing several siblings. When the current root is a `Document`, Morphin uses its `documentElement` as the root. Pass trusted or sanitized HTML. Morphin applies the HTML as supplied.

Morphin can be imported in Node.js. Calls there require nodes from a DOM implementation such as jsdom.

### Options

#### `contentOnly`

Defaults to `false`. Set it to `true` to update the children and keep the wrapper and its attributes. Pass `null` or an empty string to clear unprotected children.

```js
morph(list, '<li>One</li><li>Two</li>', { contentOnly: true });
```

#### `consumeInput`

Defaults to `false`, leaving caller-owned DOM input intact. Set it to `true` if Morphin may move new subtrees out of the incoming DOM. Treat the incoming tree as consumed. HTML strings already produce private incoming nodes.

#### `key`

Defaults to `id`. Pass an attribute name or a function that returns a stable, unique string. Return `null`, `undefined` or an empty string for an unkeyed element. For example, `"0"` is a key and the number `0` is ignored. Duplicate keys disable identity matching for those keys and trigger `onWarning`.

```js
morph(list, '<li data-key="b">B</li><li data-key="a">A</li>', {
  contentOnly: true,
  key: 'data-key',
});
```

#### `keepFocus`

Defaults to `true`. If the update detaches the focused element, Morphin tries to restore focus and text selection to that element or its replacement with the same ID. Field values follow the incoming state unless `keepValue` applies.

#### `keepValue`

Accepts `true` for all matching controls or an element predicate. Capture the active element before the call if the predicate depends on focus.

```js
const active = form.ownerDocument.activeElement;
form = morph(form, serverHTML, { keepValue: (field) => field === active });
```

#### `skip`

Accepts a selector or predicate. Preserves an element and its attributes. Its children remain unchanged unless `islands` selects a keyed descendant. The default matches `[data-morphin="false"]`. A custom rule replaces that default and is consulted on incoming nodes during key matching. Use `keepMissing` if the server omits the entire widget.

#### `skipAttributes`

Preserves all attributes of matching current elements while updating their children. Pass a selector or predicate, e.g. `skipAttributes: '[data-widget]'`. Use `keepValue` separately for unsaved form input.

#### `keepAttributes`

Pass a list of qualified attribute names or a predicate, e.g. `keepAttributes: (el, name) => el.matches('details') && name === 'open'`. Selected attributes stay present or absent as they were. Use `keepValue` separately to protect live drafts.

#### `islands`

By default (`null`), Morphin leaves skipped regions opaque. Pass a CSS selector to update specific keyed descendants inside them.

```html
<section data-morphin="false">
  <canvas></canvas>
  <output id="total" data-live>12</output>
</section>
```

```js
morph(section, '<section data-morphin="false"><output id="total" data-live>13</output></section>', {
  islands: '[data-live]',
});
```

The existing output now reads `13`. The canvas stays in place. Both outputs must match the selector and share a unique key within this region. A marker alone has no effect. See [keyed islands](docs/api.md#keyed-islands) for matching rules.

#### `skipContent`

Accepts a selector or predicate. Updates the element's attributes and preserves its children. Their keys stay local to the protected region.

#### `replaceContent`

Accepts a selector or predicate. Rebuilds the children of a changed element. Equal subtrees stay in place.

#### `keepMissing`

Accepts a selector or predicate. Keeps a current element that the incoming tree omits, such as a widget inserted by a client script. Kept nodes are excluded from unkeyed matching.

#### `beforeUpdate`

Synchronous hook `(current, incoming) => false | void`. Return `false` to veto the update. Hooks run parents first when an element needs updating. Prepare incoming structural and key changes before calling `morph()`.

#### `beforeAdd`

Synchronous hook `(incoming, parent) => false | void`. The hook receives the actual node about to be inserted and its destination parent. Return `false` to skip this insertion. Moving an existing node never calls the hook. An intact subtree triggers a single call for its root.

#### `beforeRemove`

Synchronous hook `(node) => false | void`. Return `false` to veto a direct unmatched removal. The hook can receive text and comment nodes. Explicit `replaceContent` removals and descendant removals with their ancestor follow the rules described in the [API reference](docs/api.md#hook-boundaries).

#### `onWarning`

Receives duplicate-key warnings and defaults to `console.warn`. Throw from the callback if duplicates should interrupt the update.

### TypeScript

The package includes the `MorphInput` and `MorphOptions` types. See the [API reference](docs/api.md).

Try the [interactive demos](docs/demos.md) with `pnpm demo`.

## Testing

Run `pnpm test` for the unit suite. See the [test guide](docs/testing.md) for the coverage map, browser checks, and demos.

## Benchmark

Across 40 realistic Chromium cases, Morphin took 32% less time than morphdom 2.7.8 and 56% less than Idiomorph 0.8.0. These figures compare geometric means of paired update times. [Benchmark results and method](docs/benchmarks.md#recorded-comparison)

## Contributing

[Open an issue](https://github.com/smnandre/morphin/issues) or [submit a pull request](https://github.com/smnandre/morphin/pulls) in the [Morphin repository](https://github.com/smnandre/morphin).

## License

Morphin is released under the [MIT license](LICENSE).
