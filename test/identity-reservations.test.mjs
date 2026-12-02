import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.mjs';

const windows = [];
function setup(markup = '') {
  const window = new JSDOM(markup).window;
  windows.push(window);
  return window.document;
}
function fragment(document, markup) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  return template.content;
}
afterEach(() => { for (const window of windows.splice(0)) window.close(); });

// Found by the fuzzer (test/fuzz.mjs).
it('keeps a node inside a skipContent ancestor that is moved itself', () => {
  const document = setup('<main><fieldset id="d"><section id="s"></section><span id="v">g<div id="d"><form id="f">x</form></div></span></fieldset></main>');
  const root = document.querySelector('main'), span = root.querySelector('#v'), form = root.querySelector('#f');
  morph(root, '<fieldset id="d"><div id="d"><form id="f">x</form></div><section id="s"></section><span id="v">g</span></fieldset>', {
    contentOnly: true,
    skipContent: node => node === span,
  });
  assert.equal(form.parentNode.parentNode, span);
  assert.equal(root.querySelector('fieldset > div > form').textContent, 'x');
});

it('keeps a keyed node moved out of a replaceContent parent', () => {
  const document = setup('<main><div class="rebuild"><i id="k">x</i></div></main>');
  const root = document.querySelector('main'), node = root.querySelector('#k');
  morph(root, '<div class="rebuild"></div><i id="k">x</i>', { contentOnly: true, replaceContent: '.rebuild' });
  assert.equal(root.innerHTML, '<div class="rebuild"></div><i id="k">x</i>');
  assert.equal(root.lastChild, node);
});
