import { dom } from './dom.mjs';
import { record } from './registry.mjs';

// A rule: a selector or a predicate, on elements.
export const rule = (r) =>
  typeof r === 'string'
    ? (n) => !!dom(n).matches?.(r)
    : r
      ? (n) => dom(n).nodeType === 1 && r(n)
      : null;

// A removal veto leaves the unmatched node in place without excluding it from matching.
export function discard(node, state) {
  if (!state._beforeRemove || state._beforeRemove(node) !== false) {
    dom(node).remove();
  }
}

// keepMissing applies to elements, like the update hook.
export function keepsNode(node, state) {
  if (!state._keepUnmatched || dom(node).nodeType !== 1) {
    return false;
  }
  const entry = state._nodes.get(node);
  if (entry?._keep !== undefined) {
    return entry._keep;
  }
  const keep = !!state._keepUnmatched(node);
  // Most nodes are not kept and are consulted once: record only what is asked again.
  if (keep || entry) {
    (entry || record(node, state))._keep = keep;
  }
  return keep;
}
