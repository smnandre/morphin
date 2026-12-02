import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.mjs';
const windows = [];
afterEach(() => {
  for (const window of windows.splice(0)) window.close();
});
function setup() {
  const window = new JSDOM('<main><p id="stable">Old</p></main>').window;
  windows.push(window);
  return window.document;
}
it('consumes new subtrees only when ownership is explicitly transferred', () => {
  for (const consumeInput of [false, true]) {
    const document = setup(),
      current = document.querySelector('main'),
      incoming = current.cloneNode(false);
    incoming.innerHTML = '<p id="stable">New</p><aside><input value="server"></aside>';
    const stable = current.firstChild,
      added = incoming.lastChild;
    morph(current, incoming, { consumeInput });
    assert.equal(current.firstChild, stable);
    assert.equal(current.textContent, 'New');
    assert.equal(current.lastChild === added, consumeInput);
    assert.equal(incoming.contains(added), !consumeInput);
  }
});
it('consumes arrays, fragments and live node lists while preserving live select state', () => {
  for (const kind of ['array', 'fragment', 'nodes']) {
    const document = setup(),
      root = document.querySelector('main'),
      template = document.createElement('template');
    template.innerHTML =
      '<select multiple><option selected>A</option><option>B</option></select><b>New</b>';
    const select = template.content.firstChild;
    select.options[0].selected = false;
    select.options[1].selected = true;
    const input =
      kind === 'array'
        ? [...template.content.childNodes]
        : kind === 'fragment'
          ? template.content
          : template.content.childNodes;
    morph(root, input, { contentOnly: true, consumeInput: true });
    assert.equal(root.firstChild, select);
    assert.deepEqual(
      [...select.options].map((o) => o.selected),
      [false, true],
    );
    assert.equal(template.content.childNodes.length, 0);
  }
});
it('moves existing keyed controls into consumed new wrappers without changing their identity', () => {
  const document = setup(),
    root = document.querySelector('main');
  root.innerHTML = '<input id="field" value="old">';
  const field = root.firstChild,
    incoming = root.cloneNode(false);
  incoming.innerHTML = '<section><input id="field" value="new"><b>New</b></section>';
  morph(root, incoming, { consumeInput: true });
  assert.equal(root.querySelector('input'), field);
  assert.equal(field.value, 'new');
  assert.equal(root.textContent, 'New');
});
