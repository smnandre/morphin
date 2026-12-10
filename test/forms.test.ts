import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

describe('input ownership', () => {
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
        incoming = current.cloneNode(false) as Element;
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
      const select = template.content.firstChild as HTMLSelectElement;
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
    const field = root.firstChild as HTMLInputElement,
      incoming = root.cloneNode(false) as Element;
    incoming.innerHTML = '<section><input id="field" value="new"><b>New</b></section>';
    morph(root, incoming, { consumeInput: true });
    assert.equal(root.querySelector('input'), field);
    assert.equal(field.value, 'new');
    assert.equal(root.textContent, 'New');
  });
});

describe('form state and focus', () => {
  const contentOnly = (container, incoming, options?) =>
    morph(container, incoming, { ...options, contentOnly: true });

  const windows = [];
  const documentWith = (
    markup = '<head><title>Old</title></head><body>Old body</body>',
    options?,
  ) => {
    const window = new JSDOM(markup, options).window;
    windows.push(window);
    return window.document;
  };
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  it('keeps document-like markup inside SVG in fragment parsing', () => {
    const document = documentWith('<body><main>Old</main></body>'),
      root = document.querySelector('main');
    const result = contentOnly(
      root,
      '<svg><foreignObject><body><p>New</p></body></foreignObject></svg>',
    );
    assert.equal(result, root);
    assert.deepEqual(
      [...root.childNodes].map((n) => (n as Element).localName),
      ['svg'],
    );
    assert.equal(root.querySelector('foreignObject p').textContent, 'New');
  });

  for (const kind of ['iterable', 'node', 'fragment', 'document']) {
    it(`clones caller-owned ${kind} input and retains dirty form state`, () => {
      const markup =
        '<form><input value="default"><input type="checkbox"><textarea>default</textarea><select><option selected>A</option><option>B</option></select><select multiple><option selected>A</option><option>B</option></select></form>';
      const document = documentWith('<body>' + markup + '</body>');
      const incoming = documentWith('<body>' + markup + '</body>');
      const form = incoming.querySelector('form');
      form.querySelector('input').value = 'Typed';
      form.querySelector<HTMLInputElement>('[type=checkbox]').checked = true;
      form.querySelector<HTMLInputElement>('[type=checkbox]').indeterminate = true;
      form.querySelector('textarea').value = 'Edited';
      const selects = form.querySelectorAll('select');
      selects[0].selectedIndex = 1;
      selects[1].options[0].selected = false;
      selects[1].options[1].selected = true;
      const fragment = incoming.createDocumentFragment();
      if (kind === 'fragment') fragment.append(form);
      const parent = form.parentNode,
        sourceRoot = incoming.documentElement;
      const input =
        kind === 'iterable'
          ? incoming.body.childNodes
          : kind === 'node'
            ? form
            : kind === 'fragment'
              ? fragment
              : incoming;
      const result = morph(kind === 'document' ? document : document.body, input, {
        contentOnly: kind !== 'document',
        beforeUpdate: (_, target) => {
          const input = target as HTMLInputElement;
          if (input.type === 'checkbox') assert.equal(input.indeterminate, true);
        },
      });
      assert.equal(form.parentNode, parent);
      assert.equal(incoming.documentElement, sourceRoot);
      assert.equal(parent.firstChild, form);
      assert.equal(document.querySelector('input').value, 'Typed');
      assert.equal(document.querySelector<HTMLInputElement>('[type=checkbox]').checked, true);
      assert.equal(form.querySelector<HTMLInputElement>('[type=checkbox]').indeterminate, true);
      assert.equal(document.querySelector('textarea').value, 'Edited');
      assert.equal(document.querySelector('select').selectedIndex, 1);
      assert.deepEqual(
        [...document.querySelector<HTMLSelectElement>('select[multiple]').options].map(
          (n) => n.selected,
        ),
        [false, true],
      );
      assert.equal(form.querySelector('input').value, 'Typed');
      assert.equal(selects[0].selectedIndex, 1);
      assert.equal(result, kind === 'document' ? document.documentElement : document.body);
    });
  }

  it('snapshots live iterables without skipping nodes or detaching detached input', () => {
    const document = documentWith(
      '<body><main></main><aside><p>A</p><p>B</p><p>C</p></aside></body>',
    );
    const source = document.querySelector('aside'),
      nodes = [...source.childNodes],
      root = document.querySelector('main');
    contentOnly(root, source.childNodes);
    assert.deepEqual([...source.childNodes], nodes);
    assert.equal(root.textContent, 'ABC');
    const detached = document.createElement('section');
    detached.innerHTML = '<b>Detached</b>';
    contentOnly(root, detached);
    assert.equal(detached.parentNode, null);
    assert.equal(root.textContent, 'Detached');
  });

  it('updates template content and returns the template', () => {
    const document = documentWith('<body><template><i>Old</i></template></body>');
    const template = document.querySelector('template');
    const result = contentOnly(template, '<b>New</b><span>More</span>');
    assert.equal(result, template);
    assert.deepEqual(
      [...template.content.childNodes].map((n) => (n as Element).localName),
      ['b', 'span'],
    );
    assert.equal(template.childNodes.length, 0);
    assert.equal(template.innerHTML, '<b>New</b><span>More</span>');
  });

  it('clones dirty selections inside templates and empty single selections', () => {
    const document = documentWith(
      '<body><template><select><option>A</option><option>B</option></select></template><select><option>A</option></select></body>',
    );
    const incoming = documentWith(document.documentElement.outerHTML);
    const source = incoming.querySelector('template').content.querySelector('select');
    source.selectedIndex = 1;
    incoming.querySelector('select').selectedIndex = -1;
    morph(document, incoming);
    assert.equal(
      document.querySelector('template').content.querySelector('select').selectedIndex,
      1,
    );
    assert.equal(document.querySelector('select').selectedIndex, -1);
    assert.equal(source.selectedIndex, 1);
    assert.equal(incoming.querySelector('select').selectedIndex, -1);
  });

  const shadowForm = (form) => {
    const field = form.querySelector('input');
    for (const name of [
      'nodeType',
      'localName',
      'namespaceURI',
      'ownerDocument',
      'children',
      'childNodes',
      'firstChild',
      'parentNode',
      'contains',
      'cloneNode',
      'querySelector',
      'querySelectorAll',
      'getAttribute',
      'attributes',
    ])
      Object.defineProperty(form, name, { value: field, configurable: true });
  };

  it('uses native access for current and incoming forms while callbacks receive original nodes', () => {
    const document = documentWith(
      '<body><form id="form"><input id="field" value="old"></form></body>',
    );
    const incoming = documentWith(
      '<body><form id="form"><input id="field" value="new"></form></body>',
    );
    const current = document.querySelector('form'),
      source = incoming.querySelector('form'),
      field = document.querySelector('input');
    const sourceField = incoming.querySelector('input');
    sourceField.value = 'Typed';
    shadowForm(current);
    shadowForm(source);
    const seen = [];
    const result = morph(current, source, {
      beforeUpdate: (n) => {
        seen.push(n);
      },
    });
    assert.equal(document.querySelector('form'), current);
    assert.equal(document.querySelector('input'), field);
    assert.equal(field.value, 'Typed');
    assert.equal(incoming.querySelector('form'), source);
    assert.equal(sourceField.value, 'Typed');
    assert.ok(seen.includes(current));
    assert.equal(result, current);
  });

  it('restores focus and backward selection when a focused field changes element type', () => {
    const document = documentWith('<body><main><input id="field" value="abcdef"></main></body>');
    const field = document.querySelector('input');
    field.focus();
    field.setSelectionRange(2, 4, 'backward');
    contentOnly(document.querySelector('main'), '<textarea id="field">abcdef</textarea>');
    const replacement = document.querySelector('textarea');
    assert.equal(document.activeElement, replacement);
    assert.deepEqual(
      [replacement.selectionStart, replacement.selectionEnd, replacement.selectionDirection],
      [2, 4, 'backward'],
    );
  });

  // Found by the fuzzer: on checkboxes the value property is the attribute, so copying the live value
  // after a type change wrote value="on".
  it('leaves no value attribute when a text input becomes a checkbox without one', () => {
    const document = documentWith('<body><main><input type="text" value="x"></main></body>'),
      root = document.querySelector('main');
    (root.firstChild as HTMLInputElement).value = 'typed';
    contentOnly(root, '<input type="checkbox" checked>');
    const input = root.firstChild as HTMLInputElement;
    assert.equal(input.type, 'checkbox');
    assert.equal(input.hasAttribute('value'), false);
    assert.equal(input.value, 'on');
    assert.equal(input.checked, true);
  });
  it('restores focus and selection on a moved field without an id when moveBefore() is unavailable', () => {
    const document = documentWith(
      '<body><ul><li id="a">a</li><li id="c">c</li><li id="b"><input value="abcdef"></li></ul></body>',
    );
    const list = document.querySelector('ul'),
      item = document.getElementById('b'),
      field = item.querySelector('input');
    field.focus();
    field.setSelectionRange(1, 3);
    contentOnly(list, '<li id="b"><input value="abcdef"></li><li id="a">a</li><li id="c">c</li>');
    assert.equal(list.firstChild, item);
    assert.equal(item.querySelector('input'), field);
    assert.equal(document.activeElement, field);
    assert.deepEqual([field.selectionStart, field.selectionEnd], [1, 3]);
  });
});

describe('focus and live controls', () => {
  const windows = [];
  function documentWith(markup = '<!doctype html><html><body></body></html>') {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  }

  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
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
});
