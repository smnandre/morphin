import { compatibleNodes } from './nodes.mjs';

export function matchIslands(old, next, state, visit) {
  const keyed = new Map();
  const available = new Set(old);
  for (const node of old) {
    const id = state._key(node);
    if (id != null && id !== false) {
      keyed.set(id, keyed.has(id) ? null : node);
    }
  }
  for (let i = 0; i < next.length; i++) {
    const target = next[i];
    let node = state._nodes.get(target)?._match;
    if (!available.has(node)) {
      node = keyed.get(state._key(target));
    }
    if (!node || !available.has(node) || !compatibleNodes(node, target)) {
      node = old[i] && available.has(old[i]) && compatibleNodes(old[i], target) ? old[i] : null;
    }
    if (node) {
      available.delete(node);
      visit(node, target);
    }
  }
}
