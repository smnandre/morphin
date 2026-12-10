# Engine overview

[`morph()`](../src/morphin.ts) normalizes the current root and prepares the incoming tree. It takes ownership only of parsed strings or explicitly consumable input. It captures focus before DOM changes and restores it when needed.

1. **Prepare the update.** `run()` can return early for unchanged markup that has no live control or template state to reconcile. Otherwise it creates the per-call `Morph` state.
2. **Reserve keys.** The current and incoming key indexes account for duplicates, template contents and opaque regions. Compatible unique matches are reserved before hooks run. The records in [`registry.ts`](../src/registry.ts) keep claims separate from sibling order.
3. **Reconcile.** `_reconcile()` advances through aligned siblings, then sends the remainder to `_divergent()`. Keyed matches can move from other parents. A longest increasing subsequence identifies keyed siblings that can stay in place. `_patch()` applies attributes, control state and content, observing the rules and callbacks.
4. **Finish.** `_finish()` resolves deferred removals and final select state after options exist. The public call returns the resulting root.

[`dom.ts`](../src/dom.ts) protects access to native DOM properties when named form controls shadow them. [`nodes.ts`](../src/nodes.ts) deals with compatibility and template contents. [`policy.ts`](../src/policy.ts) handles preservation and removal decisions.

When touching a fast path, use the [test map](testing.md) to check the affected public contract against source, dist and native browsers. The [API reference](api.md) defines the visible behavior.
