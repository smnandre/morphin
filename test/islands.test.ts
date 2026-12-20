import assert from 'node:assert/strict';
import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

function boundary(t, markup: string) {
  const { window } = new JSDOM('<main data-morphin="false">' + markup + '</main>');
  t.after(() => window.close());
  return window.document.querySelector('main')!;
}

const options = { contentOnly: true, islands: '[live]' };

it('does no island discovery with omitted or null islands', (t) => {
  const root = boundary(t, '<b live id="a">old</b>');
  const child = root.firstElementChild!;
  child.matches = () => {
    throw Error('private selector evaluated');
  };
  for (const config of [{}, { islands: null }]) {
    morph(root, '<b live id="a">new</b>', {
      contentOnly: true,
      ...config,
      key: (el) => {
        assert.notEqual(el, child);
        return el.id;
      },
    });
    assert.equal(child.textContent, 'old');
  }
});

it('ignores ambiguous island keys on either side while updating unique neighbors', (t) => {
  const root = boundary(
    t,
    '<b live id="a">A</b><b live id="a">A</b><b live id="b">B</b><b live id="c">C</b>',
  );
  const warnings = [];
  morph(root, '<b live id="a">1</b><b live id="b">2</b><b live id="b">3</b><b live id="c">4</b>', {
    ...options,
    onWarning: (w) => warnings.push(w.details.keys),
  });
  assert.deepEqual(warnings, [['a', 'b']]);
  assert.equal(root.textContent, 'AAB4');
});

it('uses custom zero and symbol keys, and runs nested hooks once per change', (t) => {
  const root = boundary(t, '<div live><b live>old</b></div>');
  const symbol = Symbol();
  const calls = [];
  morph(root, '<div live><b live>new</b></div>', {
    ...options,
    key: (el) => (el.localName === 'div' ? 0 : symbol),
    beforeUpdate: (el) => {
      calls.push(el.localName);
    },
  });
  assert.deepEqual(calls, ['div', 'b']);
  assert.equal(root.textContent, 'new');
});

it('keeps skipContent private and supports a veto on the island itself', (t) => {
  const root = boundary(t, '<div private><b live id="a">A</b></div><b live id="b">B</b>');
  morph(root, '<b live id="a">1</b><b live id="b">2</b>', {
    ...options,
    skipContent: '[private]',
    beforeUpdate: (el) => el.id !== 'b',
  });
  assert.equal(root.textContent, 'AB');
});

it('preserves local fields and template identity with caller-owned input', (t) => {
  const root = boundary(t, '<template><div live id="editor"><input value="old"></div></template>');
  const editor = root.querySelector('template')!.content.firstElementChild!;
  const field = editor.querySelector('input')!;
  field.value = 'draft';
  const holder = root.ownerDocument.createElement('section');
  holder.innerHTML = '<div live id="editor"><input value="new"><i>extra</i></div>';
  const before = holder.innerHTML;
  morph(root, holder.childNodes, { ...options, keepValue: true });
  assert.equal(holder.innerHTML, before);
  assert.equal(editor.firstChild, field);
  assert.equal(field.value, 'draft');
  assert.equal(field.defaultValue, 'new');
  assert.equal(editor.lastChild!.textContent, 'extra');
});

it('updates dirty controls even when the island markup is unchanged', (t) => {
  const markup = '<input id="a" live value="server"><input id="b" value="server">';
  const root = boundary(t, markup);
  const [a, b] = root.querySelectorAll('input');
  a.value = b.value = 'draft';
  morph(root, '<main data-morphin="false">' + markup + '</main>', { islands: '[live]' });
  assert.equal(a.value, 'server');
  assert.equal(b.value, 'draft');
});
