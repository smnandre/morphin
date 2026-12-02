# Integrating Morphin

Keep the application adapter in the consuming package. It owns request ordering, component lifecycle, dirty input tracking and policies specific to that framework.

1. Capture live state needed by synchronous predicates (focused element, dirty fields).
2. Produce trusted incoming HTML/DOM. Choose whether the incoming DOM is disposable.
3. Call `morph` with keys and the required preservation rules/hooks.
4. Store the returned root and finish your own lifecycle.

```js
import { morph } from '@smnandre/morphin';

export function updateView(root, html, dirtyFields) {
  const active = root.ownerDocument.activeElement;
  return morph(root, html, {
    keepValue: (field) => field === active || dirtyFields.has(field),
    skip: '[data-client-owned]',
  });
}
```

One callback does not replace framework ownership. `beforeRemove` is a direct-removal veto, not recursive lifecycle notification. `beforeUpdate` is not called for every node, and equal subtrees can be skipped. Keep asynchronous work outside the synchronous morph call.

Use stable keys when moved nodes must retain identity. Duplicate keys are intentionally not identities. Avoid interpreting `keepFocus` as a request to preserve all field values.

The module imports in Node without DOM globals; actually morphing requires a DOM implementation. TypeScript consumes `dist/morphin.d.ts` and `dist/api.d.ts` via package exports. The test suite also validates a consumer through the shipped ESM entry, not only direct source imports.
