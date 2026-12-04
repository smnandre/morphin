import { dom } from './dom.mjs';
import { html, key, content, compatibleNodes as compatible } from './nodes.mjs';
import { record, claim } from './registry.mjs';
import { discard, keepsNode, rule } from './policy.mjs';
import { matchIslands } from './matching.mjs';
import { islands } from './islands.mjs';

const d = dom;
// Shared stand-in for absent options: allocated once, never written.
const NONE = Object.freeze({});
const ONE_ROOT = 'morph() must produce one root node';
const PROBE = 'template,[data-morphin="false"]';
const OPTIONS = [
  'key',
  'skip',
  'islands',
  'skipContent',
  'replaceContent',
  'keepValue',
  'keepMissing',
  'beforeUpdate',
  'beforeRemove',
  'onWarning',
];
const warning = (w) => console.warn('Morphin: ' + w.message, w.details);
const controlSelector = 'template,input,textarea,select,option';
const children = (n) => d(content(n)).childNodes;
const hasControls = (n) => d(n).matches?.(controlSelector) || d(n).querySelector?.(controlSelector);
// Live state of a kept field: value and checkedness, or the selected option values.
const live = (v, tag) =>
  tag === 'select'
    ? Array.from(v.selectedOptions, (n) => n.value)
    : (tag === 'input' && v.type !== 'file') || tag === 'textarea'
      ? [v.value, v.checked]
      : null;
function restore(v, state) {
  if (v.localName === 'select') {
    for (const n of v.options) {
      n.selected = state.includes(n.value);
    }
    return;
  }
  if (v.value !== state[0]) {
    v.value = state[0];
  }
  if (v.checked !== state[1]) {
    v.checked = state[1];
  }
}

// Incoming positions of a longest increasing subsequence of seq (patience sorting).
function increasing(seq, positions) {
  const tails = [];
  const previous = [];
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
  const result = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = previous[i]) {
    result.push(positions[i]);
  }
  return result;
}

function parseHTML(doc, html) {
  const template = d(doc).createElement('template');
  template.innerHTML = html;
  return template.content;
}

// One morph. Its fields are the morph state, also read by policy.mjs, islands.mjs and registry.mjs
// (`_`-prefixed fields are mangled in the build). Methods live on the prototype, so a call allocates
// state, not closures.
class Morph {
  constructor(current, options, o, owned) {
    const k = o.key;
    const attr = k == null ? 'id' : typeof k === 'string' ? k : null;
    const skip = o.skip;
    const inner = o.skipContent;
    this._owned = owned;
    // State shared with the policy helpers.
    this._nodes = new Map();
    this._matchCount = false;
    // Identity: an attribute, indexed with native queries, or a function. An empty value is no key.
    this._keySelector = attr && '[' + attr + ']';
    this._key =
      attr === 'id'
        ? key
        : attr
          ? (n) => {
              const v = d(n);
              return (v?.nodeType === 1 && v.getAttribute(attr)) || null;
            }
          : k;
    this._beforeUpdate = o.beforeUpdate;
    this._beforeRemove = o.beforeRemove;
    this._keepUnmatched = rule(o.keepMissing);
    // Rules on current elements; skip falls back to data-morphin="false", islands to data-morphin="true".
    this._skip = skip == null ? null : rule(skip);
    this._morphInclude = o.islands ?? undefined;
    this._skipContent = rule(inner);
    this._replace = rule(o.replaceContent);
    this._keep = o.keepValue === true ? () => true : rule(o.keepValue);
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
    // Without options, the unchanged-tree shortcut needs it now; otherwise the key index finds it.
    // Whether the current tree holds form controls or templates; computed when first needed.
    this._current = current;
    this._special = options ? null : !!hasControls(current);
    this._unkeyed = false;
    this._duplicates = null;
    this._round = 0;
  }

  _keyed(n) {
    const k = this._key(n);
    return k != null && k !== false;
  }

  // Rules apply to elements only.
  _modeOf(n, view = d(n)) {
    return view?.nodeType === 1 &&
      (this._skip ? this._skip(n) : view.getAttribute('data-morphin') === 'false')
      ? 'search'
      : 'morph';
  }

  // Keys of a tree, ambiguous ones mapped to null. Ignored regions and skipped subtrees are left out.
  _index(root, source) {
    const map = new Map();
    const get = this._key;
    const put = (n, k) => {
      if (k != null && k !== false) {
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
    if (this._probe && content(root) === root && this._modeOf(root) === 'morph') {
      const view = d(root);
      if (!view.querySelector(this._probe)) {
        // A flat list is walked (fewer calls than a native query); a nested tree is queried once.
        let e = view.firstElementChild;
        let v;
        for (; e; e = v.nextElementSibling) {
          v = d(e);
          if (v.firstElementChild) {
            break;
          }
          put(e, get(e));
        }
        if (e) {
          map.clear();
          for (const n of view.querySelectorAll(this._keySelector)) {
            put(n, get(n));
          }
        }
        return map;
      }
    }
    const walk = (n, child) => {
      if (child) put(n, get(n));
      const b = this._modeOf(n);
      // Kept content stays out of identity matching, so no keyed node is taken out of it.
      if (source && this._skipContent && d(n).nodeType === 1 && this._skipContent(n)) {
        return;
      }
      if (b === 'search') {
        for (const c of islands(n, this._morphInclude)) {
          walk(c, true);
        }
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

  _attributes(a, b) {
    const av = d(a);
    const bv = d(b);
    const names = bv.getAttributeNames();
    const olds = av.getAttributeNames();
    // Work on names and string values: reading element.attributes materializes an Attr per attribute.
    // Namespaced names keep the exact path below, which matches namespace and local name, and so do
    // uppercase names on HTML elements, which getAttribute() and setAttribute() lowercase.
    let i = 0;
    if (names.length === olds.length) {
      while (i < names.length && av.getAttribute(names[i]) === bv.getAttribute(names[i])) {
        i++;
      }
      if (i === names.length) {
        return;
      }
    }
    const exact = av.namespaceURI === html ? /[:A-Z]/ : /:/;
    if (!olds.some((n) => exact.test(n)) && !names.some((n) => exact.test(n))) {
      for (const n of olds) {
        if (!bv.hasAttribute(n)) {
          av.removeAttribute(n);
        }
      }
      for (const n of names) {
        const v = bv.getAttribute(n);
        if (av.getAttribute(n) !== v) {
          try {
            av.setAttribute(n, v);
          } catch {
            av.setAttributeNodeNS(av.ownerDocument.importNode(bv.getAttributeNode(n)));
          }
        }
      }
      return;
    }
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
  _sync(a, b, instant = false) {
    const av = d(a);
    const bv = d(b);
    const tag = av.localName;
    if (av.namespaceURI !== html) {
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
      // Content-only into a select: its options carry their own selectedness and the browser picks a default.
      if (bv.localName !== 'select') {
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
  _controls(a, b, copy) {
    const av = d(a);
    const bv = d(b);
    const self = av.matches?.(controlSelector);
    if (!self && !av.querySelector?.(controlSelector)) {
      return true;
    }
    const old = self ? [a] : av.querySelectorAll(controlSelector);
    const next = self ? [b] : bv.querySelectorAll(controlSelector);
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

  // Morphs a into b. root: a is the morph root (its update hook does not apply; with morphIn, it is the
  // container). fresh: a is a new node built from b.
  _patch(a, b, root = false, fresh = false, av = d(a), bv = d(b)) {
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
      }
      // Equal markup, live form state to copy.
      else if (
        this._simple &&
        !this._duplicates &&
        !av.matches?.('template') &&
        this._modeOf(a, av) === 'morph' &&
        !av.querySelector?.('template,[data-morphin]')
      ) {
        this._controls(a, b, true);
        return;
      }
    }
    // An element without attributes cannot carry data-morphin: only a custom skip rule can apply.
    const attrs = av.nodeType === 1 && av.hasAttributes();
    const kind = attrs || this._skip ? this._modeOf(a, av) : 'morph';
    const plain = this._simple && !root && !fresh;
    if (kind === 'search') {
      const include = this._morphInclude;
      matchIslands(islands(a, include), islands(b, include), this, (x, y) => this._patch(x, y));
      return;
    }
    if (!plain && !root && this._beforeUpdate && this._beforeUpdate(a, b) === false) {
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
  _reconcile(parent, target, cursor, end, replace, first = d(target).firstChild) {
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
        // Fixed claims and kept nodes need the divergent pass.
        // Kept nodes need the divergent pass.
        if (this._keepUnmatched && keepsNode(cursor, this)) {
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
  _place(parent, t, match, cursor, replace, token) {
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
      node = this._owned && complete ? t : bv.cloneNode(complete);
    }
    if (match) {
      record(node, this)._used = token;
    }
    if (node !== cursor) {
      // moveBefore() keeps focus, iframes and animations; it throws across roots, where insertBefore() is used.
      if (match && d(parent).moveBefore && d(node).parentNode) {
        try {
          d(parent).moveBefore(node, cursor);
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
  _divergent(parent, start, cursor, end, replace) {
    const old = [];
    const list = [];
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
    // kept[i]: old[i] is kept by keepUnmatched; created for the first kept node only.
    let kept = null;
    if (this._keepUnmatched) {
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
    let matches = null;
    let stay = null;
    if (!replace && this._matchCount) {
      let position = null;
      const seq = [];
      const at = [];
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
      let match = matches ? matches[j] : nodes.get(t)?._match;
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
        match && stay?.[j] && match === matches[j] ? match : cursor,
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
  _finish() {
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
        for (let i = 0; i < values.length; i++) {
          if (v.options[i]) {
            v.options[i].selected = values[i];
          }
        }
      } else if (v.selectedIndex !== index) {
        v.selectedIndex = index;
      }
    }
  }
}

function run(current, input, options, mode, doc, consumeInput) {
  const o = options || NONE;
  const inside = !mode;
  const view = d(input);
  const type = view?.nodeType;
  let targets;
  let carrier;
  let owned = !!consumeInput;
  if (typeof input === 'string') {
    carrier = parseHTML(doc, input);
    owned = true;
  } else if (type === 11) {
    carrier = input;
  }
  if (carrier) {
    // Whitespace around morph()'s single root is not a node of its own.
    if (mode) {
      for (const side of ['firstChild', 'lastChild']) {
        while (d(carrier)[side]?.nodeType === 3 && !d(carrier)[side].data.trim()) {
          d(carrier)[side].remove();
        }
      }
    }
    targets = [...d(carrier).childNodes];
  } else if (type === 9) {
    targets = view.documentElement ? [view.documentElement] : [];
  } else {
    targets = type ? [input] : Array.isArray(input) ? input : Array.from(input || []);
  }
  if (mode === 1 && targets.length !== 1) {
    throw TypeError('morph() expects one root node; pass contentOnly: true to morph children');
  }
  const direct = mode === 1 && type && type !== 9 && type !== 11 && compatible(current, input);
  if (!carrier && !direct) {
    const parent = d(targets[0])?.parentNode;
    const siblings = parent?.nodeType === 11 && parent.childNodes;
    let i = siblings?.length === targets.length ? targets.length : -1;
    while (i > 0 && siblings[i - 1] === targets[i - 1]) i--;
    if (i === 0) {
      carrier = parent;
    } else {
      carrier = doc.createDocumentFragment();
      owned = true;
      for (const n of targets) {
        carrier.append(consumeInput ? n : cloneInput(n));
      }
      targets = [...carrier.childNodes];
    }
  }
  const target = direct ? input : inside ? carrier : targets[0];
  const m = new Morph(current, options, o, owned);
  const nodes = m._nodes;
  const get = m._key;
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
  const incoming = inside ? target : target || carrier;
  // Without any key in the current tree (one native query) there is nothing to index. Template
  // contents are invisible to selectors, so a template sends the tree through the index.
  const ids = !!m._probe;
  const bare = ids && !d(current).querySelector?.(m._keySelector + ',template');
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
    ids && !oldKeys.size && !m._keyed(current) && !d(incoming).querySelector?.(m._keySelector);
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
  const matched = targets.find(
    (t) => compatible(current, t) && (get(current) ?? null) === (get(t) ?? null),
  );
  if (matched) {
    claim(matched, current, m);
  }
  m._reconcile(parent, carrier, current, end, false);
  m._finish();
  const result = before ? d(before).nextSibling : d(parent).firstChild;
  if (result === end || d(result).nextSibling !== end) {
    throw TypeError(ONE_ROOT);
  }
  return result;
}

// Clones caller-owned input. cloneNode() copies values, checkedness and indeterminate state, but not
// select selections, here or inside templates: copy those.
function cloneInput(node, clone = d(node).cloneNode(true)) {
  const a = d(node);
  const b = d(clone);
  if (a.localName === 'template') {
    cloneInput(a.content, b.content);
  } else if (a.localName === 'select') {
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
    s = d(s).nextElementSibling, t = d(t).nextElementSibling
  ) {
    cloneInput(s, t);
  }
  return clone;
}

// Returns what refocuses the focused element, with its text selection, if the morph detached it (moved
// without moveBefore()) or replaced it (found again by id); null when nothing inside current has focus.
function captureFocus(doc, current) {
  const document = d(doc);
  const active = document.activeElement;
  const id = d(active)?.id;
  if (!active || active === document.body || !d(current).contains?.(active)) {
    return null;
  }
  let selection;
  try {
    if (d(active).selectionStart != null) {
      selection = [d(active).selectionStart, d(active).selectionEnd, d(active).selectionDirection];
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
export function morph(current, input, options) {
  let view = d(current);
  if (view.nodeType === 9 && view.documentElement) {
    current = view.documentElement;
    view = d(current);
  }
  const doc = view.ownerDocument || current;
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
  const restore = o.keepFocus === false ? null : captureFocus(doc, current);
  const result = run(current, input, only ? null : o, mode, doc, o.consumeInput === true);
  restore?.();
  return result;
}
