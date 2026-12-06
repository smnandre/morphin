import { dom, type View } from './dom.ts';
import { html, key, content, compatibleNodes as compatible } from './nodes.ts';
import { record, claim, type Entry, type State } from './registry.ts';
import { discard, keepsNode, rule } from './policy.ts';

// Public types. Only MorphInput and MorphOptions are exported; the others describe option fields.
type MorphKey = string | number | symbol;
export type MorphInput = Node | string | Iterable<Node>;
/** A CSS selector, or a predicate, evaluated on current elements (skip also on incoming elements while keys are indexed). */
type MorphRule = string | ((element: Element) => boolean);

interface MorphWarning {
  /** 'duplicate-key': keys found more than once are not used for identity. */
  code: 'duplicate-key';
  message: string;
  details: Record<string, unknown>;
}

export interface MorphOptions {
  /** Transfer ownership of incoming nodes: inserted subtrees may be moved out of incoming instead of cloned. Defaults to false. */
  consumeInput?: boolean;
  /** Morph only the content of current; current and its attributes stay. Live root control state is not copied from content input; textarea values follow native dirty-value behavior. Defaults to false. */
  contentOnly?: boolean;
  /** Identity of an element: a non-empty attribute name (indexed with native queries) or a function. An element with an empty value has no key. Defaults to 'id'. */
  key?: string | ((element: Element) => MorphKey | null | undefined);
  /** Elements left entirely as they are, attributes and content. Their descendants are never matched elsewhere. Defaults to '[data-morphin="false"]'. */
  skip?: MorphRule;
  /** Elements whose attributes are updated but whose content is left as it is. Their descendants are never matched elsewhere. */
  skipContent?: MorphRule;
  /** Changed elements whose content is rebuilt from the incoming content instead of compared. Equal subtrees stay as they are. */
  replaceContent?: MorphRule;
  /** Form fields that keep their live value, checkedness or selection (by option value); their other attributes are updated. A rule evaluated during the morph: capture the active element beforehand if the rule depends on focus. */
  keepValue?: boolean | ((element: Element) => boolean);
  /** Current elements kept in place when the incoming content does not contain them, such as elements added by client scripts. They are never morphed into server nodes. */
  keepMissing?: MorphRule;
  /** Keep the focus and text selection, or give them back to the element with the same id when it is replaced. Defaults to true. */
  keepFocus?: boolean;
  /** Advanced. Called once per element that will change, parents first; false leaves it and its content as they are (a keyed node inside may still match elsewhere unless the element is skipped). May modify incoming values before comparison. Key matches are reserved before hooks: preprocess incoming key/structure changes before calling morph. Unchanged elements are not reported. */
  beforeUpdate?: (current: Element, incoming: Element) => boolean | void;
  /** Advanced. Called before directly removing an unmatched current node; false leaves it connected in place. Does not run for descendants removed with an ancestor or for explicit replaceContent removals. Unlike keepMissing, it does not exclude unkeyed nodes from matching. */
  beforeRemove?: (current: Node) => boolean | void;
  /** Receives duplicate-key warnings: duplicates in the current tree, and in incoming content when the current tree has keys. Defaults to console.warn; throw from it for a strict mode. */
  onWarning?: (warning: MorphWarning) => void;
}

const d = dom;
// Shared stand-in for absent options: allocated once, never written.
const NONE: MorphOptions = Object.freeze({});
const ONE_ROOT = 'morph() must produce one root node';
const PROBE = 'template,[data-morphin="false"]';
const OPTIONS: (keyof MorphOptions)[] = [
  'key',
  'skip',
  'skipContent',
  'replaceContent',
  'keepValue',
  'keepMissing',
  'beforeUpdate',
  'beforeRemove',
  'onWarning',
];
const warning = (w: MorphWarning) => console.warn('Morphin: ' + w.message, w.details);
const controlSelector = 'template,input,textarea,select,option';
const children = (n: Node) => d(content(n)).childNodes;
const hasControls = (n: Node) =>
  d(n).matches?.(controlSelector) || d(n).querySelector?.(controlSelector);
// Live state of a kept field: value and checkedness, or the selected option values.
type LiveState = [string, boolean] | string[];
type Selection = [select: Node, index: number, values: boolean[] | null];
const live = (v: View, tag: string): LiveState | null =>
  tag === 'select'
    ? Array.from(v.selectedOptions, (n) => n.value)
    : (tag === 'input' && v.type !== 'file') || tag === 'textarea'
      ? [v.value, v.checked]
      : null;
function restore(v: View, state: LiveState) {
  if (v.localName === 'select') {
    for (const n of v.options) {
      n.selected = (state as string[]).includes(n.value);
    }
    return;
  }
  if (v.value !== state[0]) {
    v.value = state[0] as string;
  }
  if (v.checked !== state[1]) {
    v.checked = state[1] as boolean;
  }
}

// Incoming positions of a longest increasing subsequence of seq (patience sorting).
function increasing(seq: number[], positions: number[]): number[] {
  const tails: number[] = [];
  const previous: number[] = [];
  for (let i = 0; i < seq.length; i++) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (seq[tails[mid]] < seq[i]) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    previous[i] = low ? tails[low - 1] : -1;
    tails[low] = i;
  }
  const result: number[] = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = previous[i]) {
    result.push(positions[i]);
  }
  return result;
}

function parseHTML(doc: Document, html: string) {
  const template = doc.createElement('template');
  template.innerHTML = html;
  return template.content as DocumentFragment;
}

// One morph. Its fields are the morph state, also read by policy.ts and registry.ts
// (`_`-prefixed fields are mangled in the build). Methods live on the prototype, so a call allocates
// state, not closures.
class Morph implements State {
  // Declared, not initialized: the constructor assigns every field, and the build emits no field
  // definitions.
  declare _owned: boolean;
  declare _nodes: Map<Node, Entry>;
  declare _matchCount: boolean;
  declare _keySelector: string | null;
  declare _key: (node: Node) => MorphKey | null | undefined;
  declare _beforeUpdate: MorphOptions['beforeUpdate'];
  declare _beforeRemove: MorphOptions['beforeRemove'];
  declare _keepMissing: ((node: Node) => boolean) | null;
  declare _skip: ((node: Node) => boolean) | null;
  declare _skipContent: ((node: Node) => boolean) | null;
  declare _replace: ((node: Node) => boolean) | null;
  declare _keep: ((node: Node) => boolean) | null;
  declare _probe: string | null;
  declare _pending: Node[] | null;
  declare _selections: Selection[] | null;
  declare _forced: Set<Node> | null;
  declare _simple: boolean;
  declare _current: Node;
  declare _special: boolean | null;
  declare _unkeyed: boolean;
  declare _duplicates: Set<MorphKey> | null;
  declare _round: number;

  constructor(current: Node, options: MorphOptions | null, o: MorphOptions, owned: boolean) {
    const k = o.key;
    if (k === '') {
      throw TypeError('morph() key must be a non-empty attribute name or a function');
    }
    const attr = k == null ? 'id' : typeof k === 'string' ? k : null;
    const skip = o.skip;
    const inner = o.skipContent;
    this._owned = owned;
    // State shared with the policy helpers.
    this._nodes = new Map();
    this._matchCount = false;
    // Identity: an attribute, indexed with native queries, or a function. An empty value is no key.
    this._keySelector =
      attr &&
      '[' + attr.replace(/[^a-z_-]/giu, (c) => '\\' + c.codePointAt(0)!.toString(16) + ' ') + ']';
    this._key =
      attr === 'id'
        ? key
        : attr
          ? (n: Node) => {
              const v = d(n);
              return (v?.nodeType === 1 && v.getAttribute(attr)) || null;
            }
          : (n: Node) => {
              if (d(n)?.nodeType !== 1) return null;
              const value = (k as (element: Element) => MorphKey | null | undefined)(n as Element);
              // false, from untyped callers, also means no key.
              return value === '' || (value as unknown) === false ? null : value;
            };
    this._beforeUpdate = o.beforeUpdate;
    this._beforeRemove = o.beforeRemove;
    this._keepMissing = rule(o.keepMissing);
    // Rules on current elements; skipped regions are completely opaque.
    this._skip = skip == null ? null : rule(skip);
    this._skipContent = rule(inner);
    this._replace = rule(o.replaceContent);
    this._keep = o.keepValue === true ? () => true : rule(o.keepValue || null);
    // With selector rules and an attribute key, one native probe tells whether the fast key index applies.
    this._probe =
      !attr || typeof skip === 'function' || typeof inner === 'function'
        ? null
        : (skip == null ? PROBE : 'template,' + skip) + (inner ? ',' + inner : '');
    // Collections that most morphs never fill are created on first use.
    this._pending = null;
    this._selections = null;
    this._forced = null;
    this._simple = !options;
    // Whether the current tree holds form controls or templates. Without options, the unchanged-tree
    // shortcut needs it now; otherwise it is computed when first needed.
    this._current = current;
    this._special = options ? null : !!hasControls(current);
    this._unkeyed = false;
    this._duplicates = null;
    this._round = 0;
  }

  _keyed(n: Node) {
    return this._key(n) != null;
  }

  // Rules apply to elements only.
  _skipped(n: Node, view: View = d(n)): boolean {
    return (
      view?.nodeType === 1 &&
      (this._skip ? this._skip(n) : view.getAttribute('data-morphin') === 'false')
    );
  }

  // Keys of a tree, ambiguous ones mapped to null. Ignored regions and skipped subtrees are left out.
  _index(root: Node, source: boolean): Map<MorphKey, Node | null> {
    const map = new Map<MorphKey, Node | null>();
    const get = this._key;
    const put = (n: Node, k: MorphKey | null | undefined) => {
      if (k != null) {
        const seen = map.get(k);
        if (seen !== undefined) {
          (this._duplicates ??= new Set()).add(k);
          map.set(k, null);
        } else {
          map.set(k, n);
        }
      }
    };
    // Without index options and without templates or ignored regions (one native probe), ids come from a
    // walk of a flat list or from one native query; in Firefox a JS walk of a deep tree costs up to twice
    // as much. Templates and ignored regions need the full walk below.
    // A current root whose content is kept goes through the walk, which leaves that content out.
    if (
      this._probe &&
      content(root) === root &&
      !this._skipped(root) &&
      !(source && this._skipContent?.(root))
    ) {
      const view = d(root);
      if (!view.querySelector(this._probe)) {
        // A flat list is walked (fewer calls than a native query); a nested tree is queried once.
        let e = view.firstElementChild;
        let v: View;
        for (; e; e = v.nextElementSibling) {
          v = d(e);
          if (v.firstElementChild) {
            break;
          }
          put(e, get(e));
        }
        if (e) {
          map.clear();
          for (const n of view.querySelectorAll(this._keySelector!)) {
            put(n, get(n));
          }
        }
        return map;
      }
    }
    const walk = (n: Node, child?: boolean) => {
      if (child) put(n, get(n));
      const skipped = this._skipped(n);
      // Kept content stays out of identity matching, so no keyed node is taken out of it.
      if (source && this._skipContent && d(n).nodeType === 1 && this._skipContent(n)) {
        return;
      }
      if (skipped) {
        return;
      }
      // Identity and protection rules concern elements; template contents still use content(n).
      for (let c = d(content(n)).firstElementChild; c; c = d(c).nextElementSibling) {
        walk(c, true);
      }
    };
    walk(root);
    return map;
  }

  _attributes(a: Node, b: Node) {
    const av = d(a);
    const bv = d(b);
    // Qualified names and values alone cannot prove equality: namespaces and prefixes matter,
    // including programmatic attributes without a prefix and case-sensitive HTML attributes.
    const old = av.attributes;
    for (let i = old.length - 1; i >= 0; i--) {
      const x = old[i];
      if (!bv.hasAttributeNS(x.namespaceURI, x.localName)) {
        av.removeAttributeNS(x.namespaceURI, x.localName);
      }
    }
    for (const x of bv.attributes) {
      const o = av.getAttributeNodeNS(x.namespaceURI, x.localName);
      if (o?.name === x.name) {
        if (o.value !== x.value) {
          o.value = x.value;
        }
      } else {
        av.setAttributeNodeNS(av.ownerDocument.importNode(x));
      }
    }
  }

  // Copies live form state. Select selections are applied in finish(), after their options exist.
  _sync(a: Node, b: Node, instant = false) {
    const av = d(a);
    const bv = d(b);
    const tag = av.localName;
    if (av.namespaceURI !== html || bv.namespaceURI !== html || tag !== bv.localName) {
      return;
    }
    if (tag === 'input' || tag === 'textarea') {
      if ((tag === 'textarea' || av.type !== 'file') && av.value !== bv.value) {
        av.value = bv.value;
        if (tag === 'input') {
          const v = bv.getAttribute('value');
          if (av.getAttribute('value') !== v) {
            v == null ? av.removeAttribute('value') : av.setAttribute('value', v);
          }
        }
      }
      if (tag === 'input' && av.checked !== bv.checked) {
        av.checked = bv.checked;
      }
    } else if (tag === 'option') {
      if (av.selected !== bv.selected) {
        av.selected = bv.selected;
      }
    } else if (tag === 'select') {
      if (instant && !av.multiple) {
        if (av.selectedIndex !== bv.selectedIndex) {
          av.selectedIndex = bv.selectedIndex;
        }
        return;
      }
      (this._selections ??= []).push([
        a,
        bv.selectedIndex,
        av.multiple || !this._simple ? Array.from(bv.options, (n) => n.selected) : null,
      ]);
    }
  }

  // Pairs the form controls of two equal-markup subtrees (positions match). With copy, copies their live
  // state; otherwise tells whether it already matches what isEqualNode cannot see (templates hide content).
  _controls(a: Node, b: Node, copy?: boolean) {
    const av = d(a);
    const bv = d(b);
    const self = av.matches?.(controlSelector);
    if (!self && !av.querySelector?.(controlSelector)) {
      return true;
    }
    const old: ArrayLike<Node> = self ? [a] : av.querySelectorAll(controlSelector);
    const next: ArrayLike<Node> = self ? [b] : bv.querySelectorAll(controlSelector);
    for (let i = 0; i < old.length; i++) {
      if (copy) {
        this._sync(old[i], next[i], true);
        continue;
      }
      const x = d(old[i]);
      const y = d(next[i]);
      const tag = x.localName;
      if (tag === 'template' || x.namespaceURI !== html) {
        return false;
      }
      if (
        tag === 'option'
          ? x.selected !== y.selected
          : tag === 'select'
            ? x.selectedIndex !== y.selectedIndex || x.multiple
            : x.value !== y.value || x.checked !== y.checked
      ) {
        return false;
      }
    }
    return true;
  }

  // Morphs a into b. root: a's update hook and attribute copy do not apply (a is the contentOnly
  // container, or a shallow clone of b). fresh: a is a new node built from b.
  _patch(a: Node, b: Node, root = false, fresh = false, av: View = d(a), bv: View = d(b)): void {
    // Text and comments are updated directly: hooks and boundaries apply to elements.
    if (av.nodeType === 3 || av.nodeType === 8) {
      if (av.data !== bv.data) {
        av.data = bv.data;
      }
      return;
    }
    const local = av.localName;
    const space = av.namespaceURI;
    const inner = local === 'template' && space === html ? av.content : a;
    if (inner === a && !(root && bv.nodeType === 11) && av.isEqualNode(b)) {
      const special = this._special ?? (this._special = !!hasControls(this._current));
      if (this._beforeUpdate) {
        if (!root && (!special || this._controls(a, b)) && !this._replace?.(a)) {
          return;
        }
      } else if (!special || !hasControls(a)) {
        return;
      } else if (
        // Equal markup, live form state to copy.
        this._simple &&
        !this._duplicates &&
        !av.matches?.('template') &&
        !this._skipped(a, av) &&
        !av.querySelector?.(PROBE)
      ) {
        this._controls(a, b, true);
        return;
      }
    }
    // An element without attributes cannot carry data-morphin: only a custom skip rule can apply.
    const attrs = av.nodeType === 1 && av.hasAttributes();
    const skipped = (attrs || !!this._skip) && this._skipped(a, av);
    const plain = this._simple && !root && !fresh;
    if (skipped) {
      return;
    }
    if (
      !plain &&
      !root &&
      this._beforeUpdate &&
      this._beforeUpdate(a as Element, b as Element) === false
    ) {
      return;
    }
    // Kept fields: their live state is saved here and restored once the element is updated.
    const tag = space === html ? local : '';
    const saved = !plain && !root && this._keep?.(a) && live(av, tag);
    if (!root && av.nodeType === 1 && (attrs || bv.hasAttributes())) {
      this._attributes(a, b);
    }
    if (!plain && this._skipContent?.(a)) {
      if (saved) {
        restore(av, saved);
      }
      return;
    }
    if (!saved && (tag === 'input' || tag === 'textarea' || tag === 'select')) {
      this._sync(a, b);
    }
    const parent = inner;
    const next = content(b, bv);
    this._reconcile(parent, next, d(parent).firstChild, null, fresh || !!this._replace?.(a));
    if (tag === 'option') {
      this._sync(a, b);
    }
    if (saved) {
      restore(av, saved);
    }
  }

  // Reconciles parent's children from cursor to end with target's children: pairwise while aligned,
  // then the divergent remainder.
  _reconcile(
    parent: Node,
    target: Node,
    cursor: Node | null,
    end: Node | null,
    replace: boolean,
    first: Node | null = d(target).firstChild,
  ) {
    let t = first;
    const nodes = this._nodes;
    if (!replace) {
      while (cursor && cursor !== end && t) {
        const av = d(cursor);
        const bv = d(t);
        if (
          av.nodeType !== bv.nodeType ||
          av.localName !== bv.localName ||
          av.namespaceURI !== bv.namespaceURI
        ) {
          break;
        }
        const match = nodes.get(t)?._match;
        if (match ? match !== cursor : !this._unkeyed && (this._keyed(t) || this._keyed(cursor))) {
          break;
        }
        // Kept nodes need the divergent pass.
        if (this._keepMissing && keepsNode(cursor, this)) {
          break;
        }
        this._patch(cursor, t, false, false, av, bv);
        cursor = av.nextSibling;
        t = bv.nextSibling;
      }
    }
    if ((cursor && cursor !== end) || t) {
      this._divergent(parent, t, cursor, end, replace);
    }
  }

  // Inserts the node for t at cursor: its match, or a new node. Returns the next cursor, or false
  // when nothing was inserted.
  _place(
    parent: Node,
    t: Node,
    match: Node | null | undefined,
    cursor: Node | null,
    replace: boolean,
    token: number,
  ): Node | null {
    const bv = d(t);
    const nodes = this._nodes;
    let node = match;
    let complete = false;
    if (!node) {
      // Leaves cannot contain a matched descendant. Only containers need a key search.
      complete =
        !this._matchCount ||
        bv.nodeType !== 1 ||
        (!bv.firstElementChild && bv.localName !== 'template');
      if (!complete && this._keySelector) {
        complete = true;
        for (const n of d(content(t)).querySelectorAll?.(this._keySelector + ',template') || []) {
          if (nodes.get(n)?._match || d(n).localName === 'template') {
            complete = false;
            break;
          }
        }
      }
      node = complete ? (this._owned ? t : cloneInput(t)) : bv.cloneNode(false);
    }
    if (match) {
      record(node, this)._used = token;
    }
    if (node !== cursor) {
      // moveBefore() keeps focus, iframes and animations; it throws across roots, where insertBefore() is used.
      if (match && d(parent).moveBefore && d(node).parentNode) {
        try {
          d(parent).moveBefore!(node, cursor);
        } catch {
          d(parent).insertBefore(node, cursor);
        }
      } else {
        d(parent).insertBefore(node, cursor);
      }
    }
    if (!complete && node !== t) {
      this._patch(node, t, !match, replace && !match);
    }
    return d(node).nextSibling;
  }

  // Matches the remaining incoming siblings by key, then by order among compatible unkeyed nodes;
  // removes or defers the removal of unused current siblings.
  _divergent(
    parent: Node,
    start: Node | null,
    cursor: Node | null,
    end: Node | null,
    replace: boolean,
  ) {
    const old: Node[] = [];
    const list: Node[] = [];
    const token = ++this._round;
    const nodes = this._nodes;
    for (let n = cursor; n && n !== end; n = d(n).nextSibling) {
      old.push(n);
    }
    for (let n = start; n; n = d(n).nextSibling) {
      list.push(n);
    }
    if (replace) {
      cursor = null;
    }
    // kept[i]: old[i] is kept by keepMissing; created for the first kept node only.
    let kept: boolean[] | null = null;
    if (this._keepMissing) {
      for (let i = 0; i < old.length; i++) {
        if (!nodes.get(old[i])?._claims && keepsNode(old[i], this)) {
          (kept ??= [])[i] = true;
        }
      }
    }
    // Keyed matches already in this parent keep their place when they form the longest increasing
    // run of current positions; only the others move. This makes moves minimal: removing the first
    // item moves nothing, moving one item moves one node, a reversal moves n-1.
    // matches[j] is list[j]'s claimed match, stay[j] whether it keeps its place.
    let matches: (Node | undefined)[] | null = null;
    let stay: boolean[] | null = null;
    if (!replace && this._matchCount) {
      let position: Map<Node, number> | null = null;
      const seq: number[] = [];
      const at: number[] = [];
      let sorted = true;
      matches = new Array(list.length);
      for (let j = 0; j < list.length; j++) {
        const m = (matches[j] = nodes.get(list[j])?._match);
        if (!m || d(m).parentNode !== parent) {
          continue;
        }
        // indexOf beats building a map on short sibling lists.
        const i =
          old.length < 48
            ? old.indexOf(m)
            : ((position ??= new Map(old.map((n, i) => [n, i]))).get(m) ?? -1);
        if (i >= 0) {
          sorted &&= !seq.length || seq[seq.length - 1] < i;
          seq.push(i);
          at.push(j);
        }
      }
      if (seq.length) {
        stay = new Array(list.length);
        for (const j of sorted ? at : increasing(seq, at)) {
          stay[j] = true;
        }
      }
    }
    let scan = 0;
    for (let j = 0; j < list.length; j++) {
      const t = list[j];
      let match: Node | null | undefined = matches ? matches[j] : nodes.get(t)?._match;
      while (cursor && cursor !== end && nodes.get(cursor)?._keep) {
        cursor = d(cursor).nextSibling;
      }
      if (replace) {
        if (match) {
          (this._forced ??= new Set()).add(match);
        }
        match = null;
      }
      if (!match && !replace && !this._keyed(t)) {
        for (let i = scan; i < old.length; i++) {
          const n = old[i];
          const e = nodes.get(n);
          if (!e?._claims && !e?._keep && !this._keyed(n) && compatible(n, t)) {
            match = n;
            scan = i + 1;
            break;
          }
        }
      }
      // A staying match is morphed where it is; the cursor jumps past it.
      cursor = this._place(
        parent,
        t,
        match,
        match && stay?.[j] && match === matches![j] ? match : cursor,
        replace,
        token,
      );
    }
    for (let i = 0; i < old.length; i++) {
      const n = old[i];
      const e = nodes.get(n);
      if (e?._used === token || d(n).parentNode !== parent) {
        continue;
      }
      // A claimed node is moved by its claimant; it is removed at the end only if it lost its claim.
      if (e?._claims) {
        if (replace) {
          (this._pending ??= []).push(n);
        }
      } else if (replace) {
        (this._forced ??= new Set()).add(n);
      } else if (!kept?.[i]) {
        if (this._matchCount) {
          (this._pending ??= []).push(n);
        } else {
          discard(n, this);
        }
      }
    }
  }

  // Deferred removals, then select selections.
  _finish(): void {
    const nodes = this._nodes;
    for (const n of this._forced || []) {
      if (d(n).parentNode) {
        d(n).remove();
      }
    }
    for (const n of this._pending || []) {
      if (d(n).parentNode && !nodes.get(n)?._claims) {
        discard(n, this);
      }
    }
    for (const [n, index, values] of this._selections || []) {
      const v = d(n);
      if (v.multiple) {
        for (let i = 0; i < values!.length; i++) {
          if (v.options[i]) {
            v.options[i].selected = values![i];
          }
        }
      } else if (v.selectedIndex !== index) {
        v.selectedIndex = index;
      }
    }
  }
}

function run(
  current: Node,
  input: MorphInput | null,
  options: MorphOptions | null,
  mode: 0 | 1,
  doc: Document,
  consumeInput: boolean,
): Node {
  const o = options || NONE;
  const inside = !mode;
  // A string input reads as a node without nodeType.
  const view = d(input as Node | null);
  const type = view?.nodeType;
  let targets: Node[];
  let carrier: Node | null | undefined;
  let owned = !!consumeInput;
  if (typeof input === 'string') {
    carrier = parseHTML(doc, input);
    owned = true;
  } else if (type === 11) {
    carrier = input as DocumentFragment;
  }
  if (carrier) {
    targets = [...d(carrier).childNodes];
    // Ignore surrounding whitespace without mutating caller-owned input, even on invalid roots.
    if (mode) {
      let first = 0;
      let last = targets.length;
      const blank = (n: Node) => n.nodeType === 3 && !(n as Text).data.trim();
      while (first < last && blank(targets[first])) first++;
      while (last > first && blank(targets[last - 1])) last--;
      if (first || last !== targets.length) {
        targets = targets.slice(first, last);
        carrier = null;
      }
    }
  } else if (type === 9) {
    const root = (view as unknown as Document).documentElement;
    targets = root ? [root] : [];
  } else {
    targets = type
      ? [input as Node]
      : Array.isArray(input)
        ? input
        : Array.from((input as Iterable<Node> | null) || []);
  }
  if (mode === 1 && targets.length !== 1) {
    throw TypeError('morph() expects one root node; pass contentOnly: true to morph children');
  }
  const direct =
    mode === 1 && type && type !== 9 && type !== 11 && compatible(current, input as Node);
  if (!carrier && !direct) {
    const parent = d(targets[0])?.parentNode;
    const siblings = parent?.nodeType === 11 ? parent.childNodes : null;
    let i = siblings?.length === targets.length ? targets.length : -1;
    while (i > 0 && siblings![i - 1] === targets[i - 1]) i--;
    if (i === 0) {
      carrier = parent;
    } else {
      const transfer = owned;
      const fragment = doc.createDocumentFragment();
      owned = true;
      for (const n of targets) {
        fragment.append(transfer ? n : cloneInput(n));
      }
      carrier = fragment;
      targets = [...fragment.childNodes];
    }
  }
  // With contentOnly, carrier is always set; otherwise there is exactly one target.
  const target = (direct ? input : inside ? carrier : targets[0]) as Node;
  const m = new Morph(current, options, o, owned);
  const nodes = m._nodes;
  const warn = o.onWarning || warning;
  // Unchanged tree without options: one comparison.
  if (!options && !m._special) {
    const old = children(current);
    let i = 0;
    if (inside && old.length === targets.length) {
      while (i < old.length && d(old[i]).isEqualNode(targets[i])) {
        i++;
      }
      if (i === old.length) {
        return current;
      }
    }
    if (mode === 1 && d(current).isEqualNode(target)) {
      return current;
    }
  }
  const incoming = (inside ? target : target || carrier) as Node;
  // Without any key in the current tree (one native query) there is nothing to index. Template
  // contents are invisible to selectors, so a template sends the tree through the index.
  const ids = !!m._probe;
  const bare =
    ids &&
    content(current) === current &&
    !d(current).querySelector?.(m._keySelector + ',template');
  const oldKeys = bare ? new Map() : m._index(current, true);
  // Root identities are paired separately; indexes describe descendants.
  // Both are elements (they carry ids): compare their tags.
  if (oldKeys.size) {
    m._index(incoming, false).forEach((t, k) => {
      const n = oldKeys.get(k);
      const a = n && d(n);
      const b = t && d(t);
      if (a && b && compatible(n, t, a, b) && !nodes.get(t)?._match) {
        claim(t, n, m);
      }
    });
  }
  if (m._duplicates) {
    warn({
      code: 'duplicate-key',
      message: 'duplicate keys are ignored for identity matching',
      details: { keys: [...m._duplicates] },
    });
  }
  // With the default key and no id anywhere, nothing is keyed: skip per-node key reads.
  m._unkeyed =
    ids && !oldKeys.size && !m._keyed(current) && !d(incoming).querySelector?.(m._keySelector!);
  if (inside || (mode === 1 && compatible(current, target))) {
    m._patch(current, target, !!inside);
    m._finish();
    return current;
  }
  // The root is replaced or removed: reconcile it among its siblings.
  const parent = d(current).parentNode || doc.createDocumentFragment();
  if (!d(current).parentNode) {
    d(parent).append(current);
  }
  const before = d(current).previousSibling;
  const end = d(current).nextSibling;
  m._reconcile(parent, carrier!, current, end, false);
  m._finish();
  const result = before ? d(before).nextSibling : d(parent).firstChild;
  if (result === end || d(result!).nextSibling !== end) {
    throw TypeError(ONE_ROOT);
  }
  return result!;
}

// Clones caller-owned input. cloneNode() copies values, checkedness and indeterminate state, but not
// select selections, here or inside templates: copy those.
function cloneInput(node: Node, clone: Node = d(node).cloneNode(true)): Node {
  const a = d(node);
  const b = d(clone);
  if (a.namespaceURI === html && a.localName === 'template') {
    cloneInput(a.content, b.content);
  } else if (a.namespaceURI === html && a.localName === 'select') {
    if (a.multiple) {
      for (let i = 0; i < a.options.length; i++) {
        b.options[i].selected = a.options[i].selected;
      }
    } else {
      b.selectedIndex = a.selectedIndex;
    }
  }
  for (
    let s = a.firstElementChild, t = b.firstElementChild;
    s;
    s = d(s).nextElementSibling, t = d(t!).nextElementSibling
  ) {
    cloneInput(s, t!);
  }
  return clone;
}

// Returns what refocuses the focused element, with its text selection, if the morph detached it (moved
// without moveBefore()) or replaced it (found again by id); null when nothing inside current has focus.
function captureFocus(doc: Document, current: Node): (() => void) | null {
  // A document is never a form: no view needed.
  const document = doc;
  const active = document.activeElement;
  const id = d(active)?.id;
  if (!active || active === document.body || !d(current).contains?.(active)) {
    return null;
  }
  let selection: [number, number, 'forward' | 'backward' | 'none' | undefined] | undefined;
  try {
    if (d(active).selectionStart != null) {
      const view = d(active);
      selection = [
        view.selectionStart,
        view.selectionEnd,
        view.selectionDirection,
      ] as typeof selection;
    }
  } catch {}
  return () => {
    const now = document.activeElement;
    const field =
      !(now && now !== document.body) &&
      (document.contains(active) ? active : id && document.getElementById(id));
    if (!field) {
      return;
    }
    const view = d(field);
    view.focus?.();
    if (selection && view.setSelectionRange && view.selectionStart === view.selectionEnd) {
      try {
        view.setSelectionRange(...selection);
      } catch {}
    }
  };
}

/**
 * Morphs current toward incoming and returns the root: current, or its replacement when the root tag
 * changes. With contentOnly, morphs current's content and returns current.
 */
export function morph(current: Node, input: MorphInput | null, options?: MorphOptions): Node {
  let view = d(current);
  const documentElement = view.nodeType === 9 && (current as Document).documentElement;
  if (documentElement) {
    current = documentElement;
    view = d(current);
  }
  // A document has no ownerDocument: it is its own.
  const doc = (view.ownerDocument || current) as Document;
  const o = options || NONE;
  const mode = o.contentOnly ? 0 : 1;
  // contentOnly, keepFocus and consumeInput alone keep the unchanged-tree shortcut and plain paths.
  // Options are read by name, so non-enumerable ones count too.
  let only = true;
  for (const name of OPTIONS) {
    if (o[name] !== undefined) {
      only = false;
      break;
    }
  }
  const refocus = o.keepFocus === false ? null : captureFocus(doc, current);
  const result = run(current, input, only ? null : o, mode, doc, o.consumeInput === true);
  refocus?.();
  return result;
}
