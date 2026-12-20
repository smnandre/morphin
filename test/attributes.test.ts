import assert from 'node:assert/strict';
import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

function page(t, html: string) {
  const { window } = new JSDOM(html);
  t.after(() => window.close());
  return window.document.body.firstElementChild!;
}

it('keeps only selected wrappers while reconciling their content', (t) => {
  const root = page(
    t,
    '<main class="old"><section private open><i class="old">old</i></section></main>',
  );
  const child = root.querySelector('i');
  morph(root, '<main class="new"><section hidden><i class="new">new</i></section></main>', {
    skipAttributes: '[private]',
  });
  assert.equal(
    root.outerHTML,
    '<main class="new"><section private="" open=""><i class="new">new</i></section></main>',
  );
  assert.equal(root.querySelector('i'), child);
});

it('skipAttributes preserves markup but accepts the live text value', (t) => {
  const input = page(t, '<input value="old">') as HTMLInputElement;
  input.value = 'dirty';
  morph(input, '<input value="new" disabled>', { skipAttributes: (el) => el === input });
  assert.equal(input.defaultValue, 'old');
  assert.equal(input.value, 'new');
  assert.equal(input.disabled, false);
});

it('keeps named attributes across additions, changes, and removals without touching caller input', (t) => {
  const root = page(t, '<section class="old" open data-x="keep"></section>');
  const target = root.ownerDocument.createElement('section');

  target.setAttribute('hidden', '');
  target.setAttribute('data-x', 'server');
  target.className = 'new';
  const original = target.outerHTML;
  morph(root, target, { keepAttributes: ['hidden', 'open', 'data-x'] });
  assert.equal(root.outerHTML, '<section class="new" open="" data-x="keep"></section>');
  assert.equal(target.outerHTML, original);
});

it('checks filtered attributes on ordinary rows and namespaced SVG', (t) => {
  const root = page(
    t,
    '<main><b a="1" b="2" c="3" d="4" e="5"></b><svg><use xlink:href="#a"/></svg></main>',
  );
  morph(
    root,
    '<main><b a="0" b="0" c="3" d="4" e="5"></b><svg><use xlink:href="#b"/></svg></main>',
    { keepAttributes: (el, name) => (el.localName === 'b' ? name === 'a' : name === 'xlink:href') },
  );
  assert.equal(root.firstElementChild!.getAttribute('a'), '1');
  assert.equal(root.firstElementChild!.getAttribute('b'), '0');
  assert.equal(
    root.querySelector('use')!.getAttributeNS('http://www.w3.org/1999/xlink', 'href'),
    '#a',
  );
});

it('keeps reflected attributes and protects a live draft independently', (t) => {
  const root = page(t, '<main><input value="old"><input type="checkbox" value="old"></main>');
  const [text, box] = root.querySelectorAll('input');
  text.value = 'draft';
  morph(root, '<main><input value="server"><input type="checkbox" checked value="server"></main>', {
    keepAttributes: ['value'],
    keepValue: (el) => el === text,
  });
  assert.equal(text.value, 'draft');
  assert.equal(text.defaultValue, 'old');
  assert.equal(box.value, 'old');
  assert.equal(box.checked, true);
});
