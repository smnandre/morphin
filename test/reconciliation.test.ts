import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

describe('reconciliation shortcuts', () => {
  const windows = [];
  function documentWith(markup = '<!doctype html><html><body></body></html>') {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  }

  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  describe('optimized morph regressions', () => {
    it('replaces incompatible siblings in order while leaving the incoming DOM intact', () => {
      const document = documentWith(
        '<main><b>Before</b><i>A</i><i>B</i><i>C</i><i>D</i></main>' +
          '<main><b>Before</b><p>First</p><p>Second</p><p>Third</p></main>',
      );
      const [current, incoming] = document.querySelectorAll('main');
      const retained = current.firstElementChild;
      const outgoing = Array.from(current.querySelectorAll('i'));
      const incomingNodes = Array.from(incoming.querySelectorAll('p'));

      assert.equal(morph(current, incoming), current);
      assert.equal(current.firstElementChild, retained);
      assert.ok(current.isEqualNode(incoming));
      assert.ok(outgoing.every((node) => !node.isConnected));
      assert.deepEqual([...incoming.querySelectorAll('p')], incomingNodes);
      assert.ok(incomingNodes.every((node) => node.parentElement === incoming));
    });
    it('synchronizes equal root controls from live properties, including empty single selection', () => {
      const document = documentWith(
        '<input value="initial"><textarea>initial</textarea><select><option>A</option><option>B</option></select>',
      );
      for (const current of [...document.body.children] as HTMLSelectElement[]) {
        const incoming = current.cloneNode(true) as HTMLSelectElement;
        if (current.localName === 'select') incoming.selectedIndex = -1;
        else incoming.value = 'incoming live';
        morph(current, incoming);
        if (current.localName === 'select') assert.equal(current.selectedIndex, -1);
        else assert.equal(current.value, 'incoming live');
      }
    });

    it('falls back correctly when attribute names diverge after a matching prefix', () => {
      const document = documentWith(
        '<main><button id="save" class="old" title="remove">Save</button></main>',
      );
      const current = document.querySelector('main');
      const button = current.firstElementChild;
      morph(
        current,
        '<main><button id="save" class="new" aria-label="Save changes">Save</button></main>',
      );
      assert.equal(current.firstElementChild, button);
      assert.equal(button.className, 'new');
      assert.equal(button.hasAttribute('title'), false);
      assert.equal(button.getAttribute('aria-label'), 'Save changes');
      morph(
        current,
        '<main><button aria-label="Saved" class="done" id="save">Save</button></main>',
      );
      assert.equal(current.firstElementChild, button);
      assert.equal(button.getAttribute('aria-label'), 'Saved');
      assert.equal(button.className, 'done');
    });

    it('preserves selection snapshots when an update hook switches a select to multiple after its snapshot', () => {
      const document = documentWith(
        '<main><select><option selected>A</option><option>B</option></select></main>',
      );
      const current = document.querySelector('main');
      const select = current.querySelector('select');
      // The select's selection is captured before its options are updated: switching it to multiple
      // from an option's hook happens after that snapshot.
      morph(
        current,
        '<main><select><option>A</option><option selected>B</option></select></main>',
        {
          beforeUpdate(node) {
            if (node.parentNode === select) select.multiple = true;
          },
        },
      );
      assert.equal(select.multiple, true);
      assert.deepEqual(
        [...select.options].map((option) => option.selected),
        [false, true],
      );
    });

    it('preserves DOM-created attribute casing and incoming namespace prefixes', () => {
      const document = documentWith('<main><div></div><svg><use></use></svg></main>');
      const current = document.querySelector('main');
      const incoming = current.cloneNode(true) as Element;
      const attr = document.createAttributeNS(null, 'CamelCase');
      attr.value = 'new';
      incoming.querySelector('div').setAttributeNodeNS(attr);
      current.querySelector('use').setAttributeNS('urn:test', 'old:href', 'old');
      incoming.querySelector('use').setAttributeNS('urn:test', 'new:href', 'new');
      morph(current, incoming);
      assert.equal(
        current.querySelector('div').getAttributeNodeNS(null, 'CamelCase').name,
        'CamelCase',
      );
      assert.equal(
        current.querySelector('use').getAttributeNodeNS('urn:test', 'href').name,
        'new:href',
      );
      incoming.querySelector('div').removeAttributeNS(null, 'CamelCase');
      morph(current, incoming);
      assert.equal(current.querySelector('div').hasAttributeNS(null, 'CamelCase'), false);
    });

    it('does not retain ambiguous control identities through an equal-markup shortcut', () => {
      const document = documentWith(
        '<main><input id="duplicate" value="A"><input id="duplicate" value="B"></main>',
      );
      const current = document.querySelector('main');
      const previous = [...current.children];
      morph(
        current,
        '<main><input id="duplicate" value="A"><input id="duplicate" value="B"></main>',
      );
      assert.ok(previous.every((node) => node.parentNode === null));
    });

    it('synchronizes equal form subtrees from incoming live state without changing defaults or the incoming tree', () => {
      const document = documentWith(
        '<main><section><input value="default"><textarea>default</textarea><select><option selected>A</option><option>B</option></select></section><aside>Stable</aside></main>',
      );
      const current = document.querySelector('main');
      const incoming = current.cloneNode(true) as Element;
      const section = current.querySelector('section');
      const aside = current.querySelector('aside');
      const input = section.querySelector('input');
      const textarea = section.querySelector('textarea');
      const select = section.querySelector('select');
      input.value = textarea.value = 'current edit';
      select.selectedIndex = -1;
      incoming.querySelector('input').value = 'incoming edit';
      incoming.querySelector('textarea').value = 'incoming edit';
      incoming.querySelector('select').selectedIndex = 1;
      assert.equal(current.isEqualNode(incoming), true);

      morph(current, incoming);

      assert.equal(current.querySelector('section'), section);
      assert.equal(current.querySelector('aside'), aside);
      assert.equal(section.querySelector('input'), input);
      assert.equal(section.querySelector('textarea'), textarea);
      assert.equal(section.querySelector('select'), select);
      assert.equal(input.value, 'incoming edit');
      assert.equal(textarea.value, 'incoming edit');
      assert.equal(select.selectedIndex, 1);
      assert.equal(input.defaultValue, 'default');
      assert.equal(textarea.defaultValue, 'default');
      assert.equal(incoming.querySelector('input').value, 'incoming edit');
      assert.equal(incoming.querySelector('textarea').value, 'incoming edit');
      assert.equal(incoming.querySelector('select').selectedIndex, 1);
    });

    it('synchronizes nested template controls while preserving dirty private controls in equal boundaries', () => {
      const markup =
        '<main><template><template><input value="template"></template></template><section data-morphin="false"><input value="private"><div data-morphin="true"><input value="nested"></div></section></main>';
      const document = documentWith(markup);
      const current = document.querySelector('main');
      const template = current.querySelector('template');
      const nested = template.content.querySelector('template');
      const field = nested.content.querySelector('input');
      const privateField = current.querySelector<HTMLInputElement>('section > input');
      const nestedField = current.querySelector<HTMLInputElement>('[data-morphin="true"] input');
      field.value = privateField.value = nestedField.value = 'typed';

      morph(current, markup);

      assert.equal(current.querySelector('template'), template);
      assert.equal(nested.content.querySelector('input'), field);
      assert.equal(field.value, 'template');
      assert.equal(current.querySelector('section > input'), privateField);
      assert.equal(privateField.value, 'typed');
      assert.equal(current.querySelector('[data-morphin="true"] input'), nestedField);
      assert.equal(nestedField.value, 'typed');
    });

    it('honors value preservation on dirty controls within equal subtrees', () => {
      const markup =
        '<main><section><input value="server"><textarea>server</textarea></section></main>';
      const document = documentWith(markup);
      const current = document.querySelector('main');
      const input = current.querySelector('input');
      const textarea = current.querySelector('textarea');
      input.value = textarea.value = 'typed';

      morph(current, markup, { keepValue: (node) => node === input || node === textarea });

      assert.equal(current.querySelector('input'), input);
      assert.equal(current.querySelector('textarea'), textarea);
      assert.equal(input.value, 'typed');
      assert.equal(textarea.value, 'typed');
    });

    it('retains aligned siblings and the keyed tail when a new sibling is inserted', () => {
      const document = documentWith(
        '<main><p>Prefix</p><span id="anchor">Anchor</span><b id="tail">Tail</b></main>',
      );
      const current = document.querySelector('main');
      const [prefix, anchor, tail] = current.children;

      morph(
        current,
        '<p>Prefix updated</p><span id="anchor">Anchor updated</span><i>Inserted</i><b id="tail">Tail updated</b>',
        { contentOnly: true },
      );

      assert.deepEqual(
        [...current.children].map((node) => node.localName),
        ['p', 'span', 'i', 'b'],
      );
      assert.equal(current.children[0], prefix);
      assert.equal(current.children[1], anchor);
      assert.equal(current.children[3], tail);
      assert.equal(prefix.textContent, 'Prefix updated');
      assert.equal(tail.textContent, 'Tail updated');
    });

    it('reuses compatible siblings in order after unsuccessful searches in a wide list', () => {
      const document = documentWith(
        '<main>' +
          '<article>Old</article>'.repeat(10) +
          '<section>First</section><section>Second</section><b id="anchor">Anchor</b></main>',
      );
      const current = document.querySelector('main');
      const [first, second] = current.querySelectorAll('section');
      const anchor = current.querySelector('#anchor');
      const target =
        '<aside>A</aside><nav>B</nav><section>Updated first</section><aside>C</aside>' +
        '<section>Updated second</section><aside>D</aside><b id="anchor">Updated anchor</b>';

      morph(current, target, { contentOnly: true });

      assert.equal(current.innerHTML, target);
      assert.equal(current.children[2], first);
      assert.equal(current.children[4], second);
      assert.equal(current.lastElementChild, anchor);
    });

    it('retains cross-parent keys after aligned prefixes in either traversal order', () => {
      for (const destinationFirst of [false, true]) {
        const source =
          '<section id="source"><p>Prefix</p><button id="moving">Old</button></section>';
        const destination = '<aside id="destination"><p>Prefix</p></aside>';
        const document = documentWith(
          `<main><header>Stable</header>${destinationFirst ? destination + source : source + destination}</main>`,
        );
        const current = document.querySelector('main');
        const moving = current.querySelector('#moving');
        const prefixes = [...current.querySelectorAll('p')];
        const nextSource = '<section id="source"><p>Prefix updated</p></section>';
        const nextDestination =
          '<aside id="destination"><p>Prefix updated</p><button id="moving">New</button></aside>';

        morph(
          current,
          `<main><header>Stable</header>${destinationFirst ? nextDestination + nextSource : nextSource + nextDestination}</main>`,
        );

        assert.equal(current.querySelector('#destination #moving'), moving);
        assert.equal(moving.textContent, 'New');
        assert.equal(current.querySelector('#source').children.length, 1);
        assert.deepEqual([...current.querySelectorAll('p')], prefixes);
      }
    });

    it('does not reuse ambiguous keys after an aligned sibling prefix', () => {
      const document = documentWith(
        '<main><p>Prefix</p><b id="duplicate">One</b><b id="duplicate">Two</b><i id="unique">Old</i></main>',
      );
      const current = document.querySelector('main');
      const prefix = current.firstChild;
      const ambiguous = [...current.querySelectorAll('b, i')];

      morph(
        current,
        '<p>Prefix updated</p><b id="duplicate">New</b><i id="unique">First</i><i id="unique">Second</i>',
        { contentOnly: true },
      );

      assert.equal(current.firstChild, prefix);
      assert.ok(ambiguous.every((node) => node.parentNode === null));
      assert.deepEqual(
        [...current.children].map((node) => node.textContent),
        ['Prefix updated', 'New', 'First', 'Second'],
      );
    });

    it('updates scalar HTML attributes and unusual names while retaining SVG attribute namespaces', () => {
      const document = documentWith(
        '<main><button class="old" title="remove" @click="old">Go</button><svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#old" fill="red"/><foreignObject><div class="old">HTML</div></foreignObject></svg></main>',
      );
      const current = document.querySelector('main');
      const button = current.querySelector('button');
      const use = current.querySelector('use');
      const inner = current.querySelector('foreignObject div');
      const xlink = 'http://www.w3.org/1999/xlink';

      morph(
        current,
        '<main><button class="new" data-count="2" @click="next">Go</button><svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#new" stroke="blue"/><foreignObject><div class="new">HTML</div></foreignObject></svg></main>',
      );

      assert.equal(current.querySelector('button'), button);
      assert.equal(button.className, 'new');
      assert.equal(button.getAttribute('@click'), 'next');
      assert.equal(button.getAttribute('data-count'), '2');
      assert.equal(button.hasAttribute('title'), false);
      assert.equal(current.querySelector('use'), use);
      assert.equal(use.namespaceURI, 'http://www.w3.org/2000/svg');
      assert.equal(use.getAttributeNS(xlink, 'href'), '#new');
      assert.equal(use.getAttributeNodeNS(xlink, 'href').name, 'xlink:href');
      assert.equal(use.hasAttributeNS(null, 'href'), false);
      assert.equal(use.hasAttribute('fill'), false);
      assert.equal(use.getAttribute('stroke'), 'blue');
      assert.equal(current.querySelector('foreignObject div'), inner);
      assert.equal(inner.namespaceURI, 'http://www.w3.org/1999/xhtml');
      assert.equal(inner.className, 'new');
    });
  });
});
