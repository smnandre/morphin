# API

```ts
morph(current: Node, incoming: Node | string | Iterable<Node> | null, options?: MorphOptions): Node
```

The only runtime export is `morph`. Types also export `MorphOptions`, `MorphInput`, `MorphKey`, `MorphRule` and `MorphWarning`.

## Root and input

By default, the incoming input must produce exactly one root after surrounding whitespace is ignored. The root is updated or replaced according to node type, tag and namespace; the returned node is the resulting root. Invalid root counts throw before mutation.

`contentOnly: true` keeps the root and its attributes. It accepts zero, one or several incoming children; `null` or an empty string clears unprotected children. Iterables are materialized before reconciliation, not streamed.

DOM input is cloned with its live form state by default. `consumeInput: true` permits transferring new incoming subtrees; do not reuse that DOM afterwards. Parsing an HTML string creates private incoming nodes.

## Options

| Option | Default | Contract |
|---|---|---|
| `contentOnly` | `false` | Reconcile only children; keep root/attributes. |
| `consumeInput` | `false` | Incoming DOM may be moved rather than cloned. |
| `key` | `'id'` | Attribute name or `(element) => string \| number \| symbol \| null \| undefined`. Empty values are unkeyed. |
| `keepFocus` | `true` | Restore focused element/selection by ID when possible. |
| `keepValue` | unset | Boolean or predicate preserving selected fields’ live value/checkedness/selection. |
| `skip` | `[data-morphin="false"]` | Selector or predicate; preserve element/attributes/content except its explicit islands. |
| `islands` | `[data-morphin="true"]` | Selector marking updates inside skipped regions. |
| `skipContent` | unset | Selector or predicate; update attributes, preserve content. |
| `replaceContent` | unset | Selector or predicate; rebuild content instead of diffing. |
| `keepMissing` | unset | Selector or predicate; retain absent current elements and exclude them from unkeyed matching. |
| `beforeUpdate` | unset | `(current, incoming) => false \| void`; veto changing that element/subtree. |
| `beforeRemove` | unset | `(node) => false \| void`; veto a direct unmatched removal. |
| `onWarning` | `console.warn` | Receives duplicate-key warnings. Throw to make them strict errors. |

Rules inspect current elements only. Unkeyed compatible siblings match in order. Unique keys retain object identity through moves, including across parents; duplicates disable identity for that key and produce a warning.

A skipped/skipContent region excludes its descendants from global key matching. `skip`, `skipContent` and `keepValue` alone do not retain an element absent from incoming content; `keepMissing` does.

## Hook boundaries

`beforeUpdate` is synchronous, parents first, once per changed element. Equal subtrees can bypass it. It may edit incoming before comparison. A keyed descendant of a vetoed element can still match elsewhere unless an opaque skip policy excludes it.

`beforeRemove` covers direct unmatched removals, including text/comments. It is not called separately for descendants removed with their ancestor, or removals explicitly requested by `replaceContent`. It does not exclude an unkeyed element from matching; use `keepMissing` for that.

Errors propagate. A hook/rule exception can leave a partly updated DOM; no rollback transaction is provided.

## Forms and focus

Values follow incoming state unless `keepValue` applies. File inputs are not assigned a value. Select preservation uses option values. Capture the active element before morphing if the predicate depends on focus: moving without native `moveBefore` can temporarily detach it.

The engine protects traversal from form controls named `id`, `children`, `attributes`, `querySelector`, etc. No promise of head merging, navigation or full-page lifecycle is made.
