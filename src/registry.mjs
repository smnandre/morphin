export function record(node, state) {
  let entry = state._nodes.get(node);
  if (!entry) {
    state._nodes.set(node, (entry = {}));
  }
  return entry;
}

export function claim(target, node, state) {
  const entry = record(target, state);
  if (entry._match) {
    record(entry._match, state)._claims--;
  }
  state._matchCount = true;
  entry._match = node;
  const source = record(node, state);
  source._claims = (source._claims || 0) + 1;
}
