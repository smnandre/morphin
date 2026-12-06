import assert from 'node:assert/strict';
import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import * as api from '@smnandre/morphin';

it('imports one named function through package exports without browser globals', () => {
  assert.deepEqual(Object.keys(api), ['morph']);
});
it('uses the shipped module to update a keyed subtree and preserve object identity', () => {
  const window = new JSDOM('<main><i id="a">Old</i><b id="b">B</b></main>').window;
  try {
    const root = window.document.querySelector('main'),
      a = root.firstChild;
    api.morph(root, '<b id="b">B</b><i id="a">Updated</i>', { contentOnly: true });
    assert.equal(root.lastChild, a);
    assert.equal(a.textContent, 'Updated');
  } finally {
    window.close();
  }
});
it('keeps caller-owned input by default and supports explicit ownership transfer', () => {
  const window = new JSDOM('<main></main>').window;
  try {
    const root = window.document.querySelector('main');
    const input = window.document.createElement('section');
    input.innerHTML = '<p>Copy</p>';
    const original = input.firstChild;
    api.morph(root, input.childNodes, { contentOnly: true });
    assert.equal(input.firstChild, original);
    assert.notEqual(root.firstChild, original);
    api.morph(root, '', { contentOnly: true });
    api.morph(root, input.childNodes, { contentOnly: true, consumeInput: true });
    assert.equal(root.firstChild, original);
    assert.equal(input.childNodes.length, 0);
  } finally {
    window.close();
  }
});
