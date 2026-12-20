import assert from 'node:assert/strict';
import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

function page(t, html: string) {
  const { window } = new JSDOM(html);
  t.after(() => window.close());
  return window.document;
}

it('vetoes direct additions and preserves insertion order', (t) => {
  const root = page(t, '<main><i>stay</i></main>').querySelector('main')!;
  const calls = [];
  morph(root, '<main>text<!--hide--><p><b>new</b></p><i>stay</i></main>', {
    beforeAdd(node, parent) {
      assert.equal(parent, root);
      calls.push(node.nodeName);
      return node.nodeType !== 8;
    },
  });
  assert.deepEqual(calls, ['#text', '#comment', 'P']);
  assert.equal(root.innerHTML, 'text<p><b>new</b></p><i>stay</i>');
});

it('passes the inserted copy without modifying caller-owned input', (t) => {
  const doc = page(t, '<main></main>');
  const root = doc.querySelector('main')!;
  const target = doc.createElement('main');
  target.innerHTML = '<div>new</div>';
  let inserted;
  morph(root, target, {
    beforeAdd(node) {
      inserted = node;
      (node as Element).setAttribute('added', '');
    },
  });
  assert.equal(root.firstChild, inserted);
  assert.equal(root.innerHTML, '<div added="">new</div>');
  assert.equal(target.innerHTML, '<div>new</div>');
});

it('skips keyed moves and lets the hook veto an incoming wrapper', (t) => {
  const root = page(t, '<main><i id="a"></i><b id="b"></b></main>').querySelector('main')!;
  const a = root.firstChild,
    b = root.lastChild;
  const calls = [];
  morph(root, '<section><i id="a"></i></section><b id="b"></b>', {
    contentOnly: true,
    beforeAdd(node) {
      calls.push(node.nodeName);
      return false;
    },
  });
  assert.deepEqual(calls, ['SECTION']);
  assert.equal(a.parentNode, root);
  morph(root, '<b id="b"></b><div><i id="a"></i></div>', {
    contentOnly: true,
    beforeAdd(node) {
      calls.push(node.nodeName);
    },
  });
  assert.deepEqual(calls, ['SECTION', 'DIV']);
  assert.equal(root.firstChild, b);
  assert.equal(root.lastChild.firstChild, a);
});

for (const attached of [false, true]) {
  it('keeps the original root on a veto, attached=' + attached, (t) => {
    const doc = page(t, '<div><main>original</main><aside></aside></div>');
    const root = doc.querySelector('main')!;
    if (!attached) root.remove();
    const parent = root.parentNode;
    assert.equal(
      morph(root, '<article>new</article>', {
        beforeAdd: () => false,
        beforeRemove: () => assert.fail('root must stay'),
      }),
      root,
    );
    assert.equal(root.parentNode, parent);
    assert.equal(root.textContent, 'original');
  });
}
