# Morphin

Morphin updates a part of the page to match new HTML and changes only what differs.

Elements that stay keep their object identity, event listeners, focus, text selection and form state. Use it when the server renders HTML and the browser should apply it without rebuilding the DOM: live components, partial page updates, search results, form validation.

Morphin is one function, `morph()`. It has no dependencies and ships as an ES module with TypeScript declarations.

## Install

Morphin is not published on npm. Install it from the private GitHub repository:

```sh
pnpm add git+ssh://git@github.com/smnandre/morphin.git
```

```js
import { morph } from '@smnandre/morphin';
```

## Update an element

Pass the element to update and the new HTML for it:

```js
const cart = document.querySelector('#cart');

morph(cart, '<aside id="cart">3 items</aside>');
```

`morph()` returns the root element. It is the same element unless the new HTML uses another tag; then the old root is replaced. Keep the returned value when the tag can change:

```js
let panel = document.querySelector('#panel');
panel = morph(panel, html);
```

The new HTML must contain exactly one root element. Surrounding whitespace is ignored.

## Update only the content

With `contentOnly: true`, the element and its attributes stay as they are, and only its children are updated. The HTML can contain any number of nodes:

```js
const results = document.querySelector('#results');

morph(results, '<p>One</p><p>Two</p>', { contentOnly: true });
```

An empty string or `null` removes the children.

## Keep elements in lists

Morphin pairs elements by `id`. A paired element is moved and updated, never recreated, even when it changes parent.

Use `key` when list items carry another attribute:

```js
const list = document.querySelector('ul');
// <li data-key="a">A</li><li data-key="b">B</li>

morph(list, '<li data-key="b">B</li><li data-key="c">C</li><li data-key="a">A2</li>', {
  contentOnly: true,
  key: 'data-key',
});
// "b" and "a" are the same <li> objects as before, in their new order.
```

`key` also accepts a function that returns the key of an element.

When two elements share a key, that key is not used for pairing and Morphin logs a warning. Pass `onWarning` to handle warnings yourself.

## Forms and focus

Morphin keeps the focused element focused and restores its text selection.

By default, form fields take their value from the new HTML. Use `keepValue` to keep what the user typed. Fields matched by it still get their new attributes, such as an error class:

```js
const active = document.activeElement;

morph(form, html, {
  keepValue: (field) => field === active,
});
```

Read `document.activeElement` before calling `morph()`, as in the example: a field can lose focus for a moment while elements move.

## Leave parts of the page alone

Some DOM belongs to the browser side: a third-party widget, an editor, elements added by a script. Mark it in the HTML:

```html
<section data-morphin="false">
  <div class="map-widget">Not touched by Morphin</div>
  <p data-morphin="true" id="counter">Updated by Morphin</p>
</section>
```

- `data-morphin="false"`: the element, its attributes and its content stay as they are.
- `data-morphin="true"`: inside such an element, this part is updated anyway.

Options do the same from JavaScript. Each accepts a CSS selector or a function that receives an element:

| Option | Effect |
|---|---|
| `skip` | Leave the element and its content as they are. Replaces the `data-morphin="false"` default. |
| `skipContent` | Update the attributes, leave the content. |
| `replaceContent` | Rebuild the content instead of comparing it. |
| `keepMissing` | Keep the element when the new HTML no longer contains it. |

```js
morph(form, html, {
  skipContent: '[data-editor]',
  keepMissing: (element) => element.matches('.toast'),
});
```

Without `keepMissing`, an element that is absent from the new HTML is removed, even when `skip` matches it.

## Hooks

Two hooks run during the update:

- `beforeUpdate(current, incoming)`: return `false` to leave an element and its content unchanged.
- `beforeRemove(node)`: return `false` to keep a node that would be removed.

Hooks are synchronous. Run asynchronous work, request ordering and component lifecycle before or after `morph()`. The [API reference](docs/API.md) describes when each hook runs and which nodes it sees.

## Security

Morphin does not sanitize HTML. Pass only HTML that you trust or have sanitized.

## Browser support

Morphin targets browsers in [Baseline 2025](https://web.dev/baseline). Where `Element.moveBefore()` exists, moved elements keep iframe, animation and custom-element state. Other browsers fall back to `insertBefore()`, which restores focus but can reset that state.

Importing the module needs no browser globals. Calling `morph()` needs a DOM implementation, such as a browser or jsdom.

## Documentation

- [API reference](docs/API.md): every option, input type, hook and form rule
- [Contributing](CONTRIBUTING.md): build, tests and checks

## License

[MIT](LICENSE)
