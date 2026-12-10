import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

describe('keyed reservations', () => {
  const windows = [];
  function setup(markup = '') {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  }
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  // Found by the fuzzer (test/fuzz.ts).
  it('keeps a node inside a skipContent ancestor that is moved itself', () => {
    const document = setup(
      '<main><fieldset id="d"><section id="s"></section><span id="v">g<div id="d"><form id="f">x</form></div></span></fieldset></main>',
    );
    const root = document.querySelector('main'),
      span = root.querySelector('#v'),
      form = root.querySelector('#f');
    morph(
      root,
      '<fieldset id="d"><div id="d"><form id="f">x</form></div><section id="s"></section><span id="v">g</span></fieldset>',
      {
        contentOnly: true,
        skipContent: (node) => node === span,
      },
    );
    assert.equal(form.parentNode.parentNode, span);
    assert.equal(root.querySelector('fieldset > div > form').textContent, 'x');
  });

  it('reuses a reserved child past the shallow insertion probe', () => {
    const document = setup('<main><section><span id="keep">Original</span></section></main>');
    const root = document.querySelector('main')!;
    const retained = root.querySelector('#keep');
    const children = '<i>New</i>'.repeat(16);
    morph(root, `<main><aside>${children}<span id="keep">Updated</span></aside></main>`);
    assert.equal(root.querySelector('aside > #keep'), retained);
    assert.equal(retained?.textContent, 'Updated');
    assert.equal(root.querySelectorAll('aside > i').length, 16);
  });

  it('keeps a keyed node moved out of a replaceContent parent', () => {
    const document = setup('<main><div class="rebuild"><i id="k">x</i></div></main>');
    const root = document.querySelector('main'),
      node = root.querySelector('#k');
    morph(root, '<div class="rebuild"></div><i id="k">x</i>', {
      contentOnly: true,
      replaceContent: '.rebuild',
    });
    assert.equal(root.innerHTML, '<div class="rebuild"></div><i id="k">x</i>');
    assert.equal(root.lastChild, node);
  });
});

describe('minimal moves', () => {
  // Keyed reorders move as few nodes as possible: the longest run of items already in order stays.
  const windows = [];
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });
  const list = (ids) => ids.map((id) => `<li id="i${id}">${id}</li>`).join('');

  function moves(from, to, options) {
    const window = new JSDOM('').window;
    windows.push(window);
    const root = window.document.createElement('ul');
    root.innerHTML = list(from);
    window.document.body.append(root);
    const before = new Map([...root.children].map((n) => [n.id, n]));
    let count = 0;
    const insertBefore = window.Node.prototype.insertBefore;
    window.Node.prototype.insertBefore = function (node, ref) {
      if (node.parentNode === this) count++;
      return insertBefore.call(this, node, ref);
    };
    morph(root, list(to), { ...options, contentOnly: true });
    window.Node.prototype.insertBefore = insertBefore;
    assert.deepEqual(
      [...root.children].map((n) => n.textContent),
      to.map(String),
    );
    for (const n of root.children)
      if (before.has(n.id)) assert.equal(n, before.get(n.id), 'identity of ' + n.id);
    return count;
  }

  const range = (n) => Array.from({ length: n }, (_, i) => i);
  for (const options of [undefined, { beforeUpdate: () => {} }]) {
    const label = options ? ' with hooks' : '';
    it('moves nothing when the first item is removed' + label, () =>
      assert.equal(moves(range(10), range(10).slice(1), options), 0),
    );
    it('moves nothing when an item is inserted' + label, () =>
      assert.equal(moves(range(10), [0, 1, 2, 99, 3, 4, 5, 6, 7, 8, 9], options), 0),
    );
    it('moves one node when the first item goes last' + label, () =>
      assert.equal(moves(range(10), [...range(10).slice(1), 0], options), 1),
    );
    it('moves one node when the last item goes first' + label, () =>
      assert.equal(moves(range(10), [9, ...range(9)], options), 1),
    );
    it('moves two nodes when two items swap' + label, () =>
      assert.ok(moves(range(10), [0, 1, 7, 3, 4, 5, 6, 2, 8, 9], options) <= 2),
    );
    it('moves n-1 nodes for a reversal' + label, () =>
      assert.equal(moves(range(10), range(10).reverse(), options), 9),
    );
  }
});
