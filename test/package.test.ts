import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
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

describe('built bundle behavior', () => {
  const windows = [];
  function documentWith(markup = '<!doctype html><html><body></body></html>') {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  }

  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  describe('built package entry', () => {
    it('exports only morph from a single ESM file', async () => {
      const api = await import('../dist/morphin.js');
      assert.equal(typeof api.morph, 'function');
      assert.deepEqual(Object.keys(api).sort(), ['morph']);
      assert.equal('morphIn' in api, false);
      assert.equal('morphChildren' in api, false);
    });

    it('retains identities, skipped regions and content replacement in the built bundle', async () => {
      const api = await import('../dist/morphin.js');
      const document = documentWith(
        '<main><section><input id="field" value="old"></section><aside></aside><div data-morphin="false"><p>Client</p><b id="nested" data-morphin="true">Old</b></div></main>',
      );
      const root = document.querySelector('main');
      const field = root.querySelector('input');
      const privateNode = root.querySelector('p');
      api.morph(
        root,
        '<section></section><aside><input id="field" value="new"></aside><div data-morphin="false"><p>Server</p><b id="nested" data-morphin="true">New</b></div>',
        { contentOnly: true },
      );
      assert.equal(root.querySelector('aside input'), field);
      assert.equal(field.value, 'new');
      assert.equal(root.querySelector('p'), privateNode);
      assert.equal(privateNode.textContent, 'Client');
      assert.equal(root.querySelector('#nested').textContent, 'Old');

      api.morph(root, '<input id="field" value="final">', {
        contentOnly: true,
        replaceContent: (node) => node === root,
      });
      assert.equal(root.children.length, 1);
      assert.equal((root.firstChild as HTMLInputElement).value, 'final');
    });
  });
});
