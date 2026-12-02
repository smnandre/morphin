import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.mjs';

const windows = [];
afterEach(() => {
  for (const window of windows.splice(0)) window.close();
});
function fixture(markup) {
  const window = new JSDOM('<main>' + markup + '</main>').window;
  windows.push(window);
  return { window, root: window.document.querySelector('main') };
}
function incoming(root, html) {
  const next = root.cloneNode(false);
  next.innerHTML = html;
  return next;
}

for (const keyed of [false, true]) {
  it(`vetoes ${keyed ? 'deferred keyed' : 'immediate unkeyed'} removal without disconnecting`, () => {
    const { window, root } = fixture('<client-owned>Client</client-owned>' + (keyed ? '<b id="anchor">Before</b>' : ''));
    const events = [];
    window.customElements.define('client-owned', class extends window.HTMLElement {
      connectedCallback() { events.push('connected'); }
      disconnectedCallback() { events.push('disconnected'); }
    });
    const kept = root.firstChild;
    events.length = 0;
    if (keyed) kept.id = 'client';
    const calls = [];
    morph(root, incoming(root, keyed ? '<b id="anchor">After</b>' : ''), {
      beforeRemove(node) {
        assert.equal(node.isConnected, true);
        calls.push(node);
        return node !== kept;
      },
    });
    assert.equal(kept.parentNode, root);
    assert.equal(kept.isConnected, true);
    assert.deepEqual(events, []);
    assert.deepEqual(calls, [kept]);
    if (keyed) assert.equal(root.lastChild.textContent, 'After');
  });
}

it('does not exclude an unkeyed skipped node from matching incoming content', () => {
  const { root } = fixture('<aside data-client>Client</aside>');
  const kept = root.firstChild;
  const calls = [];
  morph(root, incoming(root, '<aside data-client>Server</aside>'), {
    skip: '[data-client]',
    beforeRemove(node) { calls.push(node); return false; },
  });
  assert.deepEqual([...root.childNodes], [kept]);
  assert.equal(kept.textContent, 'Client');
  assert.deepEqual(calls, []);
});

it('reports text and comments before directly removing them', () => {
  const { root } = fixture('Text<!--comment--><b>Remove</b>');
  const [text, comment, element] = root.childNodes;
  const calls = [];
  morph(root, incoming(root, ''), {
    beforeRemove(node) {
      assert.equal(node.parentNode, root);
      calls.push(node);
      return node.nodeType === 1;
    },
  });
  assert.deepEqual(calls, [text, comment, element]);
  assert.deepEqual([...root.childNodes], [text, comment]);
});

it('allows removal when beforeRemove returns undefined or true', () => {
  for (const decision of [undefined, true]) {
    const { root } = fixture('<aside>Remove</aside>');
    const removed = root.firstChild;
    let calls = 0;
    morph(root, incoming(root, ''), {
      beforeRemove(node) {
        assert.equal(node, removed);
        assert.equal(node.isConnected, true);
        calls++;
        return decision;
      },
    });
    assert.equal(calls, 1);
    assert.equal(root.childNodes.length, 0);
  }
});

it('does not veto explicit replaceContent reconstruction', () => {
  const { root } = fixture('<section><input id="field" value="before"></section>');
  const field = root.querySelector('input');
  const calls = [];
  morph(root, incoming(root, '<section><input id="field" value="after"></section>'), {
    replaceContent: 'section',
    beforeRemove(node) { calls.push(node); return false; },
  });
  assert.notEqual(root.querySelector('input'), field);
  assert.equal(root.querySelector('input').value, 'after');
  assert.deepEqual(calls, []);
});

it('reports a removed ancestor rather than every descendant removed with it', () => {
  const { root } = fixture('<section><aside>Client</aside></section>');
  const section = root.firstChild;
  const descendant = section.firstChild;
  const calls = [];
  morph(root, incoming(root, ''), {
    beforeRemove(node) { calls.push(node); return node !== descendant; },
  });
  assert.deepEqual(calls, [section]);
  assert.equal(descendant.isConnected, false);
});

it('propagates a beforeRemove error before detaching its node', () => {
  const { root } = fixture('<aside>Client</aside>');
  const kept = root.firstChild;
  assert.throws(() => morph(root, incoming(root, ''), {
    beforeRemove() { throw new Error('stop removal'); },
  }), /stop removal/);
  assert.equal(kept.parentNode, root);
  assert.equal(kept.isConnected, true);
});

it('does not report keyed nodes that move into another parent', () => {
  const { root } = fixture('<section id="source"><input id="field" value="before"></section><aside id="destination"></aside>');
  const field = root.querySelector('input');
  const calls = [];
  morph(root, incoming(root, '<section id="source"></section><aside id="destination"><input id="field" value="after"></aside>'), {
    beforeRemove(node) { calls.push(node); return false; },
  });
  assert.equal(root.querySelector('#destination input'), field);
  assert.equal(field.value, 'after');
  assert.deepEqual(calls, []);
});
