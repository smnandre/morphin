import { dom } from './dom.mjs';
import { defaultMorphInclude } from './nodes.mjs';

// Islands under root: outermost matches of the islands selector.
export function islands(root, selector = defaultMorphInclude) {
  const result = [];
  if (selector) {
    for (const node of dom(root).querySelectorAll?.(selector) || []) {
      let parent = dom(node).parentElement;
      while (parent && parent !== root && !dom(parent).matches(selector)) {
        parent = dom(parent).parentElement;
      }
      if (!parent || parent === root) {
        result.push(node);
      }
    }
  }
  return result;
}
