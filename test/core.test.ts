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

  describe('active element and focus', () => {
    it('morphs an element innerHTML from an HTML fragment', () => {
      const document = documentWith('<main id="app"><p>Before</p></main>');
      const app = document.querySelector('#app');

      const result = morph(app, '<h1>After</h1><p>Updated</p>', { contentOnly: true });

      assert.equal(result, app);
      assert.equal(app.innerHTML, '<h1>After</h1><p>Updated</p>');
      assert.deepEqual(
        [...app.childNodes].map((node) => (node as Element).localName),
        ['h1', 'p'],
      );
    });

    it('can preserve the active input value with keepValue while applying other updates', () => {
      const document = documentWith('<main><input id="field" value="initial"></main>');
      const field = document.querySelector<HTMLInputElement>('#field');
      field.value = 'typed by user';
      field.focus();

      morph(
        document.querySelector('main'),
        '<input id="field" value="from server" class="updated">',
        {
          contentOnly: true,
          keepValue: (el) => el === document.activeElement,
        },
      );

      assert.equal(document.activeElement, field);
      assert.equal(field.value, 'typed by user');
      assert.equal(field.className, 'updated');
    });
  });

  describe('focus restoration', () => {
    it('refocuses a field and its selection when a move detaches it without moveBefore', () => {
      const document = documentWith(
        '<main><section><input id="field" value="abcdef"></section><aside></aside></main>',
      );
      const field = document.querySelector('input');
      field.focus();
      field.setSelectionRange(1, 3);

      morph(
        document.querySelector('main'),
        '<section></section><aside><input id="field" value="abcdef"></aside>',
        { contentOnly: true },
      );

      assert.equal(document.querySelector('aside input'), field);
      assert.equal(document.activeElement, field);
      assert.deepEqual([field.selectionStart, field.selectionEnd], [1, 3]);
    });

    it('leaves focus alone when keepFocus is false', () => {
      const document = documentWith('<main><input id="field" value="abc"></main>');
      document.querySelector('input').focus();

      morph(document.querySelector('main'), '<textarea id="field">abc</textarea>', {
        contentOnly: true,
        keepFocus: false,
      });

      assert.equal(document.activeElement, document.body);
    });

    it('leaves the focused subtree untouched with a skip rule on the active element', () => {
      const document = documentWith(
        '<main><input id="field" value="old" class="before"><p>Old</p></main>',
      );
      const field = document.querySelector('input');
      field.focus();

      morph(
        document.querySelector('main'),
        '<input id="field" value="new" class="after"><p>New</p>',
        {
          contentOnly: true,
          skip: (el) => el === document.activeElement,
        },
      );

      assert.equal(field.className, 'before');
      assert.equal(field.value, 'old');
      assert.equal(document.querySelector('p').textContent, 'New');
    });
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

  describe('control-aware matching shortcuts', () => {
    it('retains keyed skipped regions and all descendants beside controls', () => {
      const document = documentWith(
        '<main><input><section id="owned" data-morphin="false"><p>Client</p><b id="nested" data-morphin="true">Old</b></section></main>',
      );
      const current = document.querySelector('main');
      const owned = current.querySelector('#owned');
      const privateNode = owned.querySelector('p');
      const nested = owned.querySelector('#nested');

      morph(
        current,
        '<main><input><section id="owned" data-morphin="false"><p>Server</p><b id="nested" data-morphin="true">New</b></section></main>',
      );

      assert.equal(current.querySelector('#owned'), owned);
      assert.equal(owned.querySelector('p'), privateNode);
      assert.equal(privateNode.textContent, 'Client');
      assert.equal(owned.querySelector('#nested'), nested);
      assert.equal(nested.textContent, 'Old');
    });

    it('synchronizes dirty live controls even when their markup is equal', () => {
      const markup =
        '<main><input id="text" value="server"><input id="check" type="checkbox" checked><textarea>server</textarea><select><option selected>A</option><option>B</option></select><select multiple><option selected>A</option><option>B</option></select><aside><b id="static">Unchanged</b></aside></main>';
      const document = documentWith(markup);
      const current = document.querySelector('main');
      const text = current.querySelector<HTMLInputElement>('#text');
      const check = current.querySelector<HTMLInputElement>('#check');
      const textarea = current.querySelector('textarea');
      const [single, multiple] = current.querySelectorAll('select');
      const unchanged = current.querySelector('#static');
      text.value = 'typed';
      check.checked = false;
      textarea.value = 'typed';
      single.selectedIndex = 1;
      multiple.options[0].selected = false;
      multiple.options[1].selected = true;

      morph(current, markup);

      assert.equal(text.value, 'server');
      assert.equal(check.checked, true);
      assert.equal(textarea.value, 'server');
      assert.equal(single.selectedIndex, 0);
      assert.deepEqual(
        [...multiple.options].map((option) => option.selected),
        [true, false],
      );
      assert.equal(current.querySelector('#static'), unchanged);
    });

    it('reads incoming live control properties rather than only their attributes', () => {
      const document = documentWith(
        '<main><input value="initial"><textarea>initial</textarea><select><option>A</option><option>B</option></select></main>',
      );
      const current = document.querySelector('main');
      const incoming = current.cloneNode(true) as Element;
      incoming.querySelector('input').value = 'incoming live';
      incoming.querySelector('textarea').value = 'incoming live';
      incoming.querySelector('select').selectedIndex = 1;

      morph(current, incoming);

      assert.equal(current.querySelector('input').value, 'incoming live');
      assert.equal(current.querySelector('textarea').value, 'incoming live');
      assert.equal(current.querySelector('select').selectedIndex, 1);
    });

    for (const destinationFirst of [false, true]) {
      it(`retains controls moved across parents with destination ${destinationFirst ? 'first' : 'last'}`, () => {
        const left = '<section id="left"><input id="moving" value="old"></section>';
        const right = '<section id="right"></section>';
        const document = documentWith(
          `<main>${destinationFirst ? right + left : left + right}</main>`,
        );
        const current = document.querySelector('main');
        const moving = current.querySelector<HTMLInputElement>('#moving');
        moving.value = 'typed';
        const nextLeft = '<section id="left"></section>';
        const nextRight = '<section id="right"><input id="moving" value="new"></section>';

        morph(
          current,
          `<main>${destinationFirst ? nextRight + nextLeft : nextLeft + nextRight}</main>`,
        );

        assert.equal(current.querySelector('#right #moving'), moving);
        assert.equal(moving.value, 'new');
        assert.equal(current.querySelector('#left').childNodes.length, 0);
      });
    }

    it('does not steal a key from an equal subtree when an incoming ID is duplicated', () => {
      const document = documentWith(
        '<main><input><section><b id="same">Stable</b></section><aside></aside></main>',
      );
      const current = document.querySelector('main');
      const stable = current.querySelector('#same');

      morph(
        current,
        '<main><input><section><b id="same">Stable</b></section><aside><b id="same">New duplicate</b></aside></main>',
      );

      assert.equal(current.querySelector('section #same'), stable);
      assert.notEqual(current.querySelector('aside #same'), stable);
      assert.equal(current.querySelectorAll('#same').length, 2);
    });

    it('does not match ambiguous incoming or current IDs on a form', () => {
      const document = documentWith(
        '<main><input><section><b id="duplicate">Old</b><i id="old">One</i><i id="old">Two</i></section></main>',
      );
      const current = document.querySelector('main');
      const duplicate = current.querySelector('#duplicate');
      const old = [...current.querySelectorAll('#old')];

      morph(
        current,
        '<main><input><section><b id="duplicate">First</b><b id="duplicate">Second</b><i id="old">New</i></section></main>',
      );

      assert.equal(duplicate.parentNode, null);
      assert.ok(old.every((node) => node.parentNode === null));
      assert.deepEqual(
        [...current.querySelectorAll('#duplicate')].map((node) => node.textContent),
        ['First', 'Second'],
      );
      assert.equal(current.querySelector('#old').textContent, 'New');
    });

    it('indexes template contents and synchronizes controls inside equal templates', () => {
      const markup =
        '<main><template><input id="field" value="server"><b id="moving">Old</b></template><aside></aside></main>';
      const document = documentWith(markup);
      const current = document.querySelector('main');
      const content = current.querySelector('template').content;
      const field = content.querySelector<HTMLInputElement>('#field');
      const moving = content.querySelector('#moving');
      field.value = 'typed';

      morph(current, markup);
      assert.equal(field.value, 'server');
      morph(
        current,
        '<main><template><input id="field" value="server"></template><aside><b id="moving">New</b></aside></main>',
      );

      assert.equal(current.querySelector('aside #moving'), moving);
      assert.equal(moving.textContent, 'New');
    });

    it('skips hooks for identical subtrees but visits controls whose live state differs', () => {
      const markup =
        '<main><input value="server"><section><b id="same">Stable</b></section></main>';
      const document = documentWith(markup);
      const current = document.querySelector('main');
      const input = current.querySelector('input');
      input.value = 'typed';
      const seen = [];

      morph(current, markup, {
        beforeUpdate: (node, target) => {
          seen.push(node);
          if (node === input) (target as HTMLInputElement).value = 'typed';
        },
      });

      assert.ok(seen.includes(input));
      assert.equal(input.value, 'typed');
      assert.equal(seen.includes(current.querySelector('section')), false);
      assert.equal(seen.includes(current.querySelector('#same')), false);
    });

    it('keeps keys and all content inside skipped regions private', () => {
      const document = documentWith(
        '<main><input><section data-morphin="false"><b id="private">Client</b><i data-morphin="true" id="nested">Old</i></section><aside></aside></main>',
      );
      const current = document.querySelector('main');
      const privateNode = current.querySelector('#private');
      const nested = current.querySelector('#nested');

      morph(
        current,
        '<main><input><section data-morphin="false"><b id="private">Server</b><i data-morphin="true" id="nested">New</i></section><aside><b id="private">Public</b></aside></main>',
      );

      assert.equal(current.querySelector('section #private'), privateNode);
      assert.equal(privateNode.textContent, 'Client');
      assert.notEqual(current.querySelector('aside #private'), privateNode);
      assert.equal(current.querySelector('#nested'), nested);
      assert.equal(nested.textContent, 'Old');
    });
  });

  describe('skipped regions and descendants', () => {
    it('preserves a data-morphin="false" region including marked descendants', () => {
      const document = documentWith(
        '<div id="owner" data-morphin="false"><p>Client-owned</p><b id="live" data-morphin="true">Old</b></div>',
      );
      const owner = document.querySelector('#owner');
      const clientContent = owner.querySelector('p');
      const live = document.querySelector('#live');

      morph(
        owner,
        '<div id="owner" data-morphin="false"><p>Server version</p><b id="live" data-morphin="true">New</b></div>',
      );

      assert.equal(owner.querySelector('p'), clientContent);
      assert.equal(clientContent.textContent, 'Client-owned');
      assert.equal(owner.querySelector('#live'), live);
      assert.equal(live.textContent, 'Old');
    });

    it('supports default and custom opaque skip rules', () => {
      const document = documentWith(
        '<div id="owner" data-morphin="false"><p>Client</p><b id="live" data-morphin="true">Old</b></div>',
      );
      const owner = document.querySelector('#owner');
      const clientContent = owner.querySelector('p');

      morph(
        owner,
        '<div id="owner" data-morphin="false"><p>Server</p><b id="live" data-morphin="true">New</b></div>',
      );

      assert.equal(owner.querySelector('p'), clientContent);
      assert.equal(clientContent.textContent, 'Client');
      assert.equal(owner.querySelector('#live').textContent, 'Old');

      const custom = document.createElement('div');
      custom.innerHTML =
        '<section data-owned><i>Client</i><b id="counter" data-live>0</b></section>';
      const section = custom.firstElementChild;
      const client = section.querySelector('i');
      morph(section, '<section data-owned><i>Server</i><b id="counter" data-live>1</b></section>', {
        skip: (node) => !!node.matches?.('[data-owned]'),
      });

      assert.equal(section.querySelector('i'), client);
      assert.equal(client.textContent, 'Client');
      assert.equal(section.querySelector('#counter').textContent, '0');
    });

    it('lets a custom skip rule override the default data-morphin="false" marker', () => {
      const document = documentWith('<div id="owner" data-morphin="false"><span>Old</span></div>');
      const owner = document.querySelector('#owner');

      morph(owner, '<div id="owner" data-morphin="false"><span>New</span></div>', {
        skip: (node) => node !== owner && !!node.matches?.('[data-morphin="false"]'),
      });

      assert.equal(owner.textContent, 'New');
    });
  });

  describe('optimized morph regressions', () => {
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

describe('DOM regression cases', () => {
  const windows = [];
  function setup(markup) {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  }
  function fragment(document, markup) {
    const template = document.createElement('template');
    template.innerHTML = markup;
    return template.content;
  }
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  it('keeps keyed descendants inside a replaced skipContent root', () => {
    const document = setup('<div id="r" data-x><p id="a">Old</p></div>');
    const current = document.querySelector('#r');
    const a = current.firstChild;
    const result = morph(current, '<section><p id="a">New</p></section>', {
      skipContent: '[data-x]',
    });
    assert.equal((result as Element).localName, 'section');
    assert.notEqual(result.firstChild, a);
    assert.equal(result.textContent, 'New');
  });

  it('rejects an empty key attribute before any mutation', () => {
    const document = setup('<main><p>A</p></main>');
    const current = document.querySelector('main');
    assert.throws(() => morph(current, '<main><p>B</p></main>', { key: '' }), TypeError);
    assert.equal(current.textContent, 'A');
  });

  it('evaluates skip predicates on incoming elements while indexing keys', () => {
    const document = setup('<main><div id="w">A</div></main>');
    const current = document.querySelector('main');
    const seen = new Set();
    morph(current, '<main><div id="w">B</div></main>', {
      skip: (element) => {
        seen.add(current.contains(element) ? 'current' : 'incoming');
        return false;
      },
    });
    assert.deepEqual([...seen].sort(), ['current', 'incoming']);
  });

  it('reports duplicate incoming keys only when the current tree has keys', () => {
    const document = setup('<main><p>A</p></main><aside><b id="y"></b></aside>');
    const warnings = [];
    const onWarning = (warning) => warnings.push(warning.details.keys);
    morph(document.querySelector('main'), '<i id="x"></i><i id="x"></i>', {
      contentOnly: true,
      onWarning,
    });
    assert.deepEqual(warnings, []);
    morph(document.querySelector('aside'), '<i id="x"></i><i id="x"></i>', {
      contentOnly: true,
      onWarning,
    });
    assert.deepEqual(warnings, [['x']]);
  });

  it('throws after mutation when a replaced root is kept by a removal veto', () => {
    const document = setup('<main><div>A</div></main>');
    const main = document.querySelector('main');
    assert.throws(
      () => morph(main.firstChild, '<section>B</section>', { beforeRemove: () => false }),
      /one root node/,
    );
    assert.equal(main.innerHTML, '<section>B</section><div>A</div>');
  });

  it('detects duplicate custom identities in template contents before cross-parent reuse', () => {
    const document = setup(
      '<main><section><b data-key="same">Old</b></section><aside></aside></main>',
    );
    const root = document.querySelector('main');
    const original = root.querySelector('b');
    const updated = [],
      warnings = [];
    morph(
      root,
      '<aside><b data-key="same">Public</b></aside><template><b data-key="same">Inert</b></template>',
      {
        contentOnly: true,
        key: (node) => node.getAttribute?.('data-key'),
        beforeUpdate: (node) => {
          updated.push(node);
        },
        onWarning: (warning) => warnings.push(warning),
      },
    );
    assert.deepEqual(
      warnings.map((warning) => [warning.code, warning.details.keys]),
      [['duplicate-key', ['same']]],
    );
    const publicNode = root.querySelector('aside b');
    const inertNode = root.querySelector('template').content.querySelector('b');
    assert.notEqual(publicNode, original);
    assert.notEqual(inertNode, original);
    assert.notEqual(publicNode, inertNode);
    assert.equal(original.isConnected, false);
    assert.equal(updated.includes(original), false);
    assert.equal(publicNode.textContent, 'Public');
    assert.equal(inertNode.textContent, 'Inert');
  });

  it('restores incoming live selection after keyed options cross disabled optgroups', () => {
    const document = setup(
      '<select multiple><optgroup id="left"><option id="a" selected>A</option></optgroup><optgroup id="right" disabled><option id="b">B</option></optgroup></select>',
    );
    const select = document.querySelector('select');
    const a = select.querySelector('#a');
    const b = select.querySelector('#b');
    const incoming = select.cloneNode(false) as HTMLSelectElement;
    incoming.innerHTML =
      '<optgroup id="left"><option id="b" selected>B2</option></optgroup><optgroup id="right" disabled><option id="a">A2</option></optgroup>';
    incoming.querySelector<HTMLOptionElement>('#b').selected = false;
    incoming.querySelector<HTMLOptionElement>('#a').selected = true;
    morph(select, incoming);
    assert.deepEqual([...select.options], [b, a]);
    assert.deepEqual(
      [...select.options].map((option) => option.selected),
      [false, true],
    );
    assert.deepEqual(
      [...select.options].map((option) => option.defaultSelected),
      [true, false],
    );
    assert.equal((a.parentNode as HTMLOptGroupElement).disabled, true);
    assert.equal(incoming.querySelector<HTMLOptionElement>('#a').selected, true);
  });

  it('chooses the first enabled single-select option through disabled groups and reordered keys', () => {
    const document = setup(
      '<select><option id="enabled">Old</option><optgroup id="group"><option id="disabled">Old disabled</option></optgroup></select>',
    );
    const select = document.querySelector('select');
    const enabled = select.querySelector('#enabled');
    const disabled = select.querySelector('#disabled');
    morph(
      select,
      '<optgroup id="group" disabled><option id="disabled">Disabled</option></optgroup><option disabled>Also disabled</option><option id="enabled">Enabled</option>',
      { contentOnly: true },
    );
    assert.equal(select.options[0], disabled);
    assert.equal(select.options[2], enabled);
    assert.equal(select.selectedIndex, 2);
    assert.equal(select.value, 'Enabled');
  });

  it('bounds rejected and accepted root replacements between adjacent text and comment siblings', () => {
    const document = setup(
      '<body>prefix<main>Old</main><!--after--><aside>Neighbor</aside></body>',
    );
    const root = document.querySelector('main');
    const siblings = [...document.body.childNodes];
    assert.throws(() => morph(root, fragment(document, '<i>One</i><b>Two</b>')), /one root/);
    assert.deepEqual([...document.body.childNodes], siblings);
    assert.equal(root.outerHTML, '<main>Old</main>');
    const result = morph(root, '<section>Incoming</section>');
    assert.equal((result as Element).outerHTML, '<section>Incoming</section>');
    assert.deepEqual(
      [...document.body.childNodes],
      [siblings[0], result, siblings[2], siblings[3]],
    );
    assert.equal(root.parentNode, null);
  });

  it('moves namespaced identities out of templates while replacing incompatible namespaces', () => {
    const document = setup(
      '<main><template><svg><a id="moving" href="old"></a></svg></template><a id="different">HTML</a><svg id="destination"></svg></main>',
    );
    const root = document.querySelector('main');
    const template = root.querySelector('template');
    const moving = template.content.querySelector('a');
    const htmlLink = root.querySelector('#different');
    morph(
      root,
      '<template><svg></svg></template><svg id="destination"><a id="moving" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#new"></a><a id="different">SVG</a></svg>',
      { contentOnly: true },
    );
    assert.equal(root.querySelector('#destination #moving'), moving);
    assert.equal(moving.namespaceURI, 'http://www.w3.org/2000/svg');
    assert.equal(moving.getAttributeNS('http://www.w3.org/1999/xlink', 'href'), '#new');
    assert.equal(moving.hasAttribute('href'), false);
    assert.equal(root.querySelector('template'), template);
    assert.equal(template.content.querySelector('a'), null);
    assert.notEqual(root.querySelector('#different'), htmlLink);
    assert.equal(root.querySelector('#different').namespaceURI, moving.namespaceURI);
    assert.equal(htmlLink.isConnected, false);
  });

  it('preserves ignored content with arrays and live node lists', () => {
    for (const array of [false, true]) {
      const document = setup(
        '<main data-morphin="false"><b id="nested" data-morphin="true">Old</b><i>Client</i></main>',
      );
      const root = document.querySelector('main'),
        nested = root.firstChild;
      const target = fragment(document, '<b id="nested" data-morphin="true">New</b><i>Server</i>');
      morph(root, array ? [...target.childNodes] : target.childNodes, { contentOnly: true });
      assert.equal(root.firstChild, nested);
      assert.equal(nested.textContent, 'Old');
      assert.equal(root.lastChild.textContent, 'Client');
    }
  });

  it('captures select state when children arrive as an iterable', () => {
    const document = setup('<select><option>Old</option></select>'),
      select = document.querySelector('select');
    const target = fragment(document, '<option>A</option><option selected>B</option>');
    morph(select, [...target.childNodes], { contentOnly: true });
    assert.equal(select.selectedIndex, 1);
    assert.equal(select.value, 'B');
  });

  it('replaceContent overrides keepMissing', () => {
    const document = setup('<main><p>Old</p></main>'),
      root = document.querySelector('main'),
      old = root.firstChild;
    morph(root, '<p>New</p>', {
      contentOnly: true,
      replaceContent: (node) => node === root,
      keepMissing: () => true,
    });
    assert.equal(root.childNodes.length, 1);
    assert.notEqual(root.firstChild, old);
    assert.equal(old.parentNode, null);
    assert.equal(root.textContent, 'New');
  });

  it('never reuses a source identity when incoming occurrences are ambiguous', () => {
    const document = setup('<main><b id="duplicate">Same</b></main>'),
      root = document.querySelector('main'),
      old = root.firstChild;
    morph(root, '<b id="duplicate">Same</b><b id="duplicate">Same</b>', { contentOnly: true });
    assert.equal(root.childNodes.length, 2);
    assert.ok([...root.children].every((node) => node !== old));
    assert.equal(old.parentNode, null);
  });

  it('reuses keyed descendants when the root is replaced', () => {
    const document = setup(
      '<main><section><input id="moving" value="old"></section></main><footer>Neighbor</footer>',
    );
    const root = document.querySelector('main');
    const field = root.querySelector('input');
    const neighbor = document.querySelector('footer');
    const result = morph(
      root,
      '<aside><div><input id="moving" value="new"></div></aside>',
    ) as Element;
    assert.equal(result.localName, 'aside');
    assert.equal(result.querySelector('input'), field);
    assert.equal(field.value, 'new');
    assert.equal(result.nextSibling, neighbor);
  });

  it('rescues an existing identity into template contents inside a new wrapper', () => {
    const document = setup('<main><b id="moving">Old</b></main>');
    const root = document.querySelector('main');
    const moving = root.firstChild;
    morph(root, '<article><template><b id="moving">New</b></template></article>', {
      contentOnly: true,
    });
    assert.equal(root.querySelector('template').content.firstChild, moving);
    assert.equal(moving.textContent, 'New');
  });
});

describe('integration recipes', () => {
  // The README examples, run as written.
  const windows = [];
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });
  const page = (markup) => {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  };

  it('runs the quick start', () => {
    const document = page('<aside id="cart">2 items</aside><main id="results"><p>Old</p></main>');
    const cart = document.querySelector('#cart');
    assert.equal(morph(cart, '<aside id="cart">3 items</aside>'), cart);
    assert.equal(cart.textContent, '3 items');
    const results = document.querySelector('#results');
    assert.equal(morph(results, '<p>One</p><p>Two</p>', { contentOnly: true }), results);
    assert.deepEqual(
      [...results.children].map((node) => node.textContent),
      ['One', 'Two'],
    );
  });

  it('runs the keyed list recipe', () => {
    const document = page('<ul><li data-key="a">A</li><li data-key="b">B</li></ul>');
    const list = document.querySelector('ul'),
      [a, b] = list.children;
    morph(list, '<li data-key="b">B</li><li data-key="c">C</li><li data-key="a">A2</li>', {
      contentOnly: true,
      key: 'data-key',
    });
    assert.equal(list.children[0], b);
    assert.equal(list.children[2], a);
    assert.equal(a.textContent, 'A2');
  });

  it('preserves the entire third-party widget boundary', () => {
    const markup =
      '<section data-morphin="false"><div class="third-party-widget">Keep this DOM as-is</div><div data-morphin="true" id="live-counter">Old</div></section>';
    const document = page(markup);
    const section = document.querySelector('section'),
      widget = section.firstChild;
    widget.textContent = 'Client state';
    morph(
      section,
      markup
        .replace('>Old<', '>Updated server-rendered content<')
        .replace('Keep this DOM as-is', 'Server'),
    );
    assert.equal(widget.textContent, 'Client state');
    assert.equal(document.querySelector('#live-counter').textContent, 'Old');
  });

  it('runs the forms recipe', () => {
    const document = page(
      '<form><input name="q" value="old"><input name="other" value="old"><div data-editor><p>Draft</p></div></form>',
    );
    const form = document.querySelector('form'),
      [q, other] = form.querySelectorAll('input'),
      editor = form.querySelector('div');
    q.value = 'typed';
    q.focus();
    const changedSinceRequest = new Set();
    const active = document.activeElement;
    morph(
      form,
      '<form class="invalid"><input name="q" value="server" class="error"><input name="other" value="server"><div data-editor class="error"><p>Server</p></div></form>',
      {
        keepValue: (field) => field === active || changedSinceRequest.has(field),
        skipContent: '[data-editor]',
      },
    );
    assert.equal(q.value, 'typed');
    assert.equal(q.className, 'error');
    assert.equal(other.value, 'server');
    assert.equal(editor.className, 'error');
    assert.equal(editor.textContent, 'Draft');
  });

  it('runs the component update recipe', () => {
    const document = page(
      '<div id="component"><p data-live-ignore>Client</p><div data-skip-morph><b>Old</b></div><span id="kept" data-live-name-value="child">Preserved</span></div>',
    );
    const componentRoot = document.querySelector('#component');
    const ignored = componentRoot.querySelector('p'),
      skipped = componentRoot.querySelector('b'),
      kept = componentRoot.querySelector('#kept');
    const added = document.createElement('em');
    componentRoot.append(added);
    const addedByClientScripts = new Set<Element>([added]);
    const serverHtml =
      '<div id="component"><p data-live-ignore>Server</p><div data-skip-morph><b>New</b></div><i>Before</i><span id="kept" data-live-preserve data-new="x"></span></div>';
    morph(componentRoot, serverHtml, {
      skip: '[data-live-ignore]',
      replaceContent: '[data-skip-morph]',
      keepMissing: (element) => addedByClientScripts.has(element),
      beforeUpdate(current, incoming): false | void {
        // An empty placeholder with the child's id: keep the child, add the placeholder's attributes.
        if (incoming.hasAttribute('data-live-preserve')) {
          for (const { name, value } of incoming.attributes)
            if (name !== 'data-live-preserve') current.setAttribute(name, value);
          return false;
        }
      },
    });
    assert.equal(ignored.textContent, 'Client');
    assert.notEqual(componentRoot.querySelector('b'), skipped);
    assert.equal(componentRoot.querySelector('b').textContent, 'New');
    assert.equal(componentRoot.querySelector('span'), kept);
    assert.equal(kept.textContent, 'Preserved');
    assert.equal(kept.getAttribute('data-live-name-value'), 'child');
    assert.equal(kept.getAttribute('data-new'), 'x');
    assert.equal(kept.hasAttribute('data-live-preserve'), false);
    assert.equal(kept.previousElementSibling.localName, 'i');
    assert.equal(added.parentNode, componentRoot);
  });
});
