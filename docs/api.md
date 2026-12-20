# API

```ts
morph(current: Node, incoming: Node | string | Iterable<Node> | null, options?: MorphOptions): Node
```

The only runtime export is `morph`. The package also exports the `MorphOptions` and `MorphInput` types.

## Root and input

Passing a `Document` as `current` targets its `documentElement`. The return value is the resulting root element.

By default, the incoming input must produce exactly one root after surrounding whitespace is ignored. The root is updated or replaced according to node type, tag and namespace; the returned node is the resulting root. An invalid input root count throws `morph() expects one root node` before mutation. When a replaced root is kept by `beforeRemove` or `keepMissing`, both roots remain and `morph` throws `morph() must produce one root node` after the DOM has changed.

`contentOnly: true` keeps the root and its attributes. It accepts zero, one or several incoming children; `null` or an empty string clears unprotected children. Iterables are materialized before reconciliation, not streamed.

DOM input is cloned with its live form state by default. `consumeInput: true` permits transferring new incoming subtrees; do not reuse that DOM afterwards. Parsing an HTML string creates private incoming nodes. Importing the module does not require browser globals; calling `morph` requires a DOM implementation.

## Options

| Option | Default | Contract |
|---|---|---|
| `contentOnly` | `false` | Reconcile only children; keep root/attributes. |
| `consumeInput` | `false` | Incoming DOM may be moved rather than cloned. |
| `key` | `'id'` | Attribute name or `(element) => string \| null \| undefined`. Empty values are unkeyed. |
| `keepFocus` | `true` | Restore focus and selection to the focused element, or to its replacement with the same ID. |
| `keepValue` | unset | Boolean or predicate preserving selected fields’ live value/checkedness/selection. |
| `skip` | `[data-morphin="false"]` | Preserve the element and its contents except for explicitly enabled islands. |
| `skipAttributes` | unset | Selector or predicate. Keep matching wrappers’ attributes and continue into their children. |
| `keepAttributes` | unset | Readonly list of exact qualified DOM names or `(element, name) => boolean`. Protect additions, changes and removals, including SVG attributes. |
| `islands` | `null` | CSS selector for keyed descendants to update inside a skipped region. |
| `skipContent` | unset | Selector or predicate; update attributes, preserve content. |
| `replaceContent` | unset | Selector or predicate; rebuild the content of a changed element instead of diffing. Equal subtrees stay as they are. |
| `keepMissing` | unset | Selector or predicate; retain absent current elements and exclude them from unkeyed matching. |
| `beforeUpdate` | unset | `(current, incoming) => false \| void`; veto changing that element/subtree. |
| `beforeAdd` | unset | `(incoming, parent) => false \| void`; veto direct insertion of a new node. |
| `beforeRemove` | unset | `(node) => false \| void`; veto a direct unmatched removal. |
| `onWarning` | `console.warn` | Receives duplicate-key warnings. Throw to make them strict errors. |

Key functions receive elements only. Only non-empty strings identify elements. JavaScript callers can return other values, which leave the element unkeyed without conversion. For example, `"0"` and `"-1"` are valid keys, while numbers and symbols are ignored. Attribute names are literal. An empty attribute name throws.

Rules inspect current elements. `skip` also runs on incoming elements while keys are indexed: keyed elements inside a skipped incoming element are not matched. Unkeyed compatible siblings match in order. Unique keys retain object identity through moves, including across parents; duplicates disable identity for that key and produce a warning. Duplicates found only in incoming content are reported when the current tree has keys.

A skipped/skipContent region excludes its descendants from global key matching. `skip`, `skipContent` and `keepValue` alone do not retain an element absent from incoming content; `keepMissing` does.

## Policy order

`skip` takes precedence over attribute and content updates. Only matching keyed islands receive updates inside a skipped region.

On retained elements, `skipAttributes` protects the whole attribute set. Otherwise `keepAttributes` protects individual qualified names, including absent attributes. A predicate can be called for unchanged attributes. Keep it free of side effects. Use `keepValue` separately to preserve a live draft.

## Keyed islands

When `islands` is omitted or `null`, Morphin performs no island discovery. To opt in, pass a CSS selector such as `'[data-morphin="true"]'`. The selector applies only inside a matched `skip` boundary. The marker has no built-in meaning.

- Both the current and incoming element must match the selector and have the same tag, namespace and unique key. The regular `key` option applies, including custom attributes and key functions.
- Each boundary has a private set of island keys. Duplicate island keys generate a warning and disable that match. There is no positional fallback.
- Morphin searches through private wrappers, including template contents. It updates existing islands in place. A missing or unmatched island is left alone. Discovery never inserts, moves or removes island roots.
- The outermost marked, keyed element owns its subtree. A matched pair receives a normal root morph with its own key registry, even under `contentOnly`. Hooks, field policies and nested skip boundaries still apply.
- `skipContent` alone never enables island updates. A nested element whose content is protected by `skipContent` keeps its children private.

## Hook boundaries

`beforeUpdate` is synchronous, parents first, once per changed element. Equal subtrees can bypass it. It may edit incoming values and attributes before comparison. Key matches are reserved before hooks run; changing incoming keys or structure in a hook does not rebuild those matches. Prepare identity and structural changes before calling `morph`.

A keyed descendant of a vetoed element can still match elsewhere unless an opaque skip policy excludes it.

`beforeAdd` runs synchronously for direct insertions, including text and comments. The first argument is the insertion candidate, a copy for caller-owned input. A complete subtree triggers one call. When a new wrapper needs to receive existing keyed descendants, the hook can see a shallow wrapper first. Further direct insertions into that wrapper have their own calls. Moving an existing node never triggers this hook. The hook applies to direct child insertions during `replaceContent`.

Returning `false` skips the insertion. Unrelated removals still apply. If the proposed replacement for the morph root is vetoed, the original root stays in place. A detached root uses a temporary document fragment as the destination parent.

`beforeRemove` covers direct unmatched removals, including text/comments. It is not called separately for descendants removed with their ancestor, or removals explicitly requested by `replaceContent`. It does not exclude an unkeyed element from matching; use `keepMissing` for that.

Errors propagate. A hook/rule exception can leave a partly updated DOM; no rollback transaction is provided.

## Forms and focus

Values follow incoming state unless `keepValue` applies. File inputs are not assigned a value. Select preservation uses option values. Capture the active element before morphing if the predicate depends on focus: moving without native `moveBefore` can temporarily detach it.

With `contentOnly`, incoming nodes are children, not a replacement control. Root control state is not copied from the incoming fragment. For a textarea, changing children changes its default value; the live value follows native browser behavior, including the dirty-value flag. An input root keeps its value and checkedness when its empty content is reconciled.

The engine protects traversal from form controls named `id`, `children`, `attributes`, `querySelector`, etc.

## Integration

Capture state required by synchronous predicates, produce trusted incoming content, call `morph`, then store the returned root and finish your application's lifecycle. Keep asynchronous work and recursive lifecycle notifications outside the morph call. `beforeRemove` is a direct-removal veto, and `beforeUpdate` does not report every node. `keepFocus` does not preserve all field values.

HTML must be trusted or sanitized by the caller. Morphin does not provide HTML sanitization, navigation, head merging or a component lifecycle.
