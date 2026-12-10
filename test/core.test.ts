import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

describe('morph API', () => {
  const windows = [];
  function documentWith(markup = '<!doctype html><html><body></body></html>') {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  }

  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  describe('morph()', () => {
    it('updates the root attributes and descendants while retaining the root', () => {
      const document = documentWith('<div id="app" class="before"><span>Before</span></div>');
      const current = document.querySelector('#app');

      const result = morph(current, '<div id="app" class="after"><span>After</span></div>');

      assert.equal(result, current);
      assert.equal(current.className, 'after');
      assert.equal(current.textContent, 'After');
    });

    it('returns and installs a replacement when the root type changes', () => {
      const document = documentWith('<div id="app">Before</div>');
      const current = document.querySelector('#app');

      const result = morph(current, '<section id="app">After</section>');

      assert.equal((result as Element).localName, 'section');
      assert.equal(document.body.firstElementChild, result);
      assert.notEqual(result, current);
    });

    it('requires exactly one incoming root', () => {
      const document = documentWith('<div id="app"></div>');
      const current = document.querySelector('#app');

      assert.throws(() => morph(current, ''), /expects one root node/);
      assert.throws(() => morph(current, '<p>One</p><p>Two</p>'), /contentOnly: true/);
    });

    it('uses beforeUpdate to preserve a matched root and its subtree', () => {
      const document = documentWith('<div id="app" class="before"><span>Before</span></div>');
      const current = document.querySelector('#app');
      let calls = 0;

      morph(current, '<div id="app" class="after"><span>After</span></div>', {
        beforeUpdate(node) {
          calls++;
          return node === current ? false : undefined;
        },
      });

      assert.equal(calls, 1);
      assert.equal(current.className, 'before');
      assert.equal(current.textContent, 'Before');
    });

    it('updates input live values from incoming markup', () => {
      const document = documentWith('<input id="field" value="before">');
      const current = document.querySelector<HTMLInputElement>('#field');

      morph(current, '<input id="field" value="after">');

      assert.equal(current.value, 'after');
      assert.equal(current.getAttribute('value'), 'after');
    });
  });

  describe('morph() with contentOnly', () => {
    it('morphs zero, one, or many children without replacing the container', () => {
      const document = documentWith('<ul id="list"><li>Old</li></ul>');
      const list = document.querySelector('#list');

      assert.equal(morph(list, '<li>One</li><li>Two</li>', { contentOnly: true }), list);
      assert.deepEqual(
        [...list.childNodes].map((node) => node.textContent),
        ['One', 'Two'],
      );
      assert.equal(list.children.length, 2);
      assert.equal(morph(list, '', { contentOnly: true }), list);
      assert.deepEqual([...list.childNodes], []);
      assert.equal(document.querySelector('#list'), list);
    });

    it('preserves keyed node identity through sibling reordering', () => {
      const document = documentWith('<ul id="list"><li id="a">A</li><li id="b">B</li></ul>');
      const list = document.querySelector('#list');
      const a = document.querySelector('#a');
      const b = document.querySelector('#b');

      morph(list, '<li id="b">B2</li><li id="a">A2</li>', { contentOnly: true });

      assert.equal(list.children[0], b);
      assert.equal(list.children[1], a);
      assert.deepEqual(
        [...list.children].map((node) => node.textContent),
        ['B2', 'A2'],
      );
    });

    it('preserves ordered unkeyed node identity without guessing a reorder', () => {
      const document = documentWith('<ul id="list"><li>First</li><li>Second</li></ul>');
      const list = document.querySelector('#list');
      const [first, second] = list.children;

      morph(list, '<li>First updated</li><li>Second updated</li>', { contentOnly: true });

      assert.equal(list.children[0], first);
      assert.equal(list.children[1], second);
      assert.deepEqual(
        [...list.children].map((node) => node.textContent),
        ['First updated', 'Second updated'],
      );
    });

    it('moves keyed nodes across parents and retains their identity', () => {
      const document = documentWith(
        '<main id="root"><section id="left"><i id="moving">Old</i></section><section id="right"></section></main>',
      );
      const root = document.querySelector('#root');
      const moving = document.querySelector('#moving');

      morph(
        root,
        '<main id="root"><section id="left"></section><section id="right"><i id="moving">New</i></section></main>',
      );

      assert.equal(document.querySelector('#right #moving'), moving);
      assert.equal(moving.textContent, 'New');
    });

    it('keeps missing nodes when requested with keepMissing', () => {
      const document = documentWith(
        '<ul id="list"><li id="keep">Keep me</li><li id="update">Before</li></ul>',
      );
      const list = document.querySelector('#list');
      const keep = document.querySelector('#keep');

      morph(list, '<li id="update">After</li>', {
        contentOnly: true,
        keepMissing(node) {
          return node.id === 'keep';
        },
      });

      assert.equal(list.children.length, 2);
      assert.equal(list.children[0], keep);
      assert.equal(list.children[0].textContent, 'Keep me');
      assert.equal(list.children[1].textContent, 'After');
    });

    it('accepts a generator without consuming or moving its source nodes', () => {
      const document = documentWith(
        '<ul id="list"></ul><div id="source"><li>One</li><li>Two</li></div>',
      );
      const list = document.querySelector('#list');
      const source = document.querySelector('#source');
      const nodes = [...source.children];
      function* incoming() {
        yield* nodes;
      }

      morph(list, incoming(), { contentOnly: true });

      assert.deepEqual(
        [...list.children].map((node) => node.textContent),
        ['One', 'Two'],
      );
      assert.deepEqual([...source.children], nodes);
    });
  });
});
