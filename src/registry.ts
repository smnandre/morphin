import type { MorphKey } from './types.ts';

// What one morph records about a node.
export interface Entry {
  // Incoming node: the current node it is paired with.
  _match?: Node;
  // Current node: how many incoming nodes claim it.
  _claims?: number;
  // Current node: whether keepMissing keeps it.
  _keep?: boolean;
  // Current node: the reconciliation round that placed it.
  _used?: number;
}

// The morph state read by the helpers.
export interface State {
  _nodes: Map<Node, Entry>;
  _matchCount: boolean;
  _key: (node: Node) => MorphKey | null | undefined;
  _beforeRemove: ((node: Node) => boolean | void) | undefined;
  _keepMissing: ((node: Node) => boolean) | null;
}

export function record(node: Node, state: State): Entry {
  let entry = state._nodes.get(node);
  if (!entry) {
    state._nodes.set(node, (entry = {}));
  }
  return entry;
}

export function claim(target: Node, node: Node, state: State): void {
  const entry = record(target, state);
  if (entry._match) {
    record(entry._match, state)._claims!--;
  }
  state._matchCount = true;
  entry._match = node;
  const source = record(node, state);
  source._claims = (source._claims || 0) + 1;
}
