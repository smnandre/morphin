import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';
import { execFileSync } from 'node:child_process';
import { dom } from '../src/dom.ts';
import type { View } from '../src/dom.ts';

describe('native DOM access', () => {
  const windows = [];
  const documentWith = (markup) => {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  };
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  const getters = [
    'nodeType',
    'localName',
    'nodeName',
    'tagName',
    'namespaceURI',
    'ownerDocument',
    'attributes',
    'children',
    'childNodes',
    'firstChild',
    'lastChild',
    'firstElementChild',
    'parentNode',
    'parentElement',
    'previousSibling',
    'nextSibling',
    'isConnected',
    'id',
    'name',
    'method',
    'action',
    'textContent',
    'innerHTML',
    'outerHTML',
    'elements',
    'length',
  ];
  const methods = [
    'querySelector',
    'querySelectorAll',
    'getAttribute',
    'getAttributeNS',
    'hasAttribute',
    'setAttribute',
    'removeAttribute',
    'cloneNode',
    'isEqualNode',
    'contains',
    'getRootNode',
    'insertBefore',
    'appendChild',
    'removeChild',
    'remove',
    'matches',
    'closest',
    'addEventListener',
    'dispatchEvent',
  ];
  const extras = ['actualize', 'Symbol.toStringTag'];
  const names = [...getters, ...methods, ...extras];
  const markup = (attribute) =>
    '<form id="form" data-state="old">' +
    names.map((name) => `<input ${attribute}="${name}">`).join('') +
    '</form>';
  const shadow = (form, attribute) => {
    // jsdom does not implement form named-property overrides.
    const controls = form.querySelectorAll('input');
    for (const control of controls)
      Object.defineProperty(form, control.getAttribute(attribute), {
        configurable: true,
        writable: true,
        value: control,
      });
  };

  it('imports without DOM globals and returns non-forms unchanged', () => {
    execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      `
        import assert from 'node:assert/strict';
        for(const key of ['window','document','Node','Element','HTMLFormElement'])
            Object.defineProperty(globalThis,key,{get(){throw Error('DOM global read: '+key);}});
        const {dom}=await import(${JSON.stringify(new URL('../src/dom.ts', import.meta.url).href)});
        for(const value of [null,undefined,{},0,'form'])assert.equal(dom(value),value);
    `,
    ]);
    const document = documentWith('<div></div>');
    for (const node of [
      document,
      document.querySelector('div'),
      document.createTextNode('text'),
      document.createComment('comment'),
      document.createDocumentFragment(),
      document.createElementNS('http://www.w3.org/2000/svg', 'form'),
    ])
      assert.equal(dom(node), node);
  });

  for (const attribute of ['name', 'id'])
    it(`reads native members on clobbered current and incoming forms (${attribute})`, () => {
      const document = documentWith('<main>' + markup(attribute) + '</main>');
      const current = document.querySelector('form');
      const template = document.createElement('template');
      template.innerHTML = markup(attribute);
      const incoming = template.content.firstChild;
      for (const form of [current, incoming]) {
        const prototype = Object.getPrototypeOf(form);
        const expected = new Map(getters.map((key) => [key, Reflect.get(prototype, key, form)]));
        shadow(form, attribute);
        const view = dom(form);
        assert.notEqual(view, form);
        assert.equal(dom(form), view);
        for (const key of getters) {
          assert.notEqual(form[key], expected.get(key), key);
          assert.equal(view[key], expected.get(key), key);
        }
        for (const key of methods) {
          assert.equal(typeof form[key], 'object', key);
          assert.equal(typeof view[key], 'function', key);
        }
        for (const key of extras) assert.equal(view[key], undefined, key);
        assert.equal(view[Symbol.toStringTag], 'HTMLFormElement');
        assert.equal(view.querySelector('input'), view.children[0]);
        assert.equal(view.querySelectorAll('input').length, names.length);
        assert.equal(view.getAttribute('data-state'), 'old');
        assert.equal(view.matches('form'), true);
        assert.equal(view.contains(view.firstChild), true);
        view.id = 'updated';
        assert.equal(view.getAttribute('id'), 'updated');
      }
      assert.notEqual(dom(current), dom(incoming));
      assert.equal(dom(current).isEqualNode(incoming), true);
    });

  it('binds native methods to the raw form and returns raw native results', () => {
    const document = documentWith('<main>' + markup('name') + '</main>');
    const form = document.querySelector('form');
    shadow(form, 'name');
    const view = dom(form),
      child = document.createElement('span');
    const { insertBefore, removeChild, cloneNode, remove, setAttribute } = view;
    setAttribute.call(null, 'data-state', 'new');
    assert.equal(view.getAttribute('data-state'), 'new');
    assert.equal(insertBefore.call(null, child, view.firstChild), child);
    assert.equal(child.parentNode, form);
    assert.equal(view.querySelector('span'), child);
    assert.equal(view.children[0], child);
    assert.equal(removeChild(child), child);
    assert.equal(child.parentNode, null);
    const clone = cloneNode(true);
    assert.equal(clone[Symbol.toStringTag], 'HTMLFormElement');
    assert.equal(view.isEqualNode(clone), true);
    assert.equal(dom(clone).ownerDocument, document);
    assert.notEqual(dom(clone), view);
    assert.equal(view.getRootNode(), document);
    assert.equal(view.closest('form'), form);
    const parent = document.querySelector('main');
    let observed;
    view.addEventListener('check', function (event) {
      observed = [this, event.target, event.currentTarget];
    });
    assert.equal(view.dispatchEvent(new document.defaultView.Event('check')), true);
    assert.deepEqual(observed, [form, form, form]);
    const identities = new Map<Node, string>([[form, 'current']]);
    assert.equal(identities.get(parent.firstChild), 'current');
    remove();
    assert.equal(parent.firstChild, null);
    assert.equal(view.parentNode, null);
  });

  it('uses native setters with the raw receiver despite own-property shadows', () => {
    const document = documentWith(markup('name'));
    const form = document.querySelector('form');
    shadow(form, 'name');
    const view = dom(form) as View & HTMLFormElement,
      idControl = form.id,
      textControl = form.textContent;
    view.id = 'renamed';
    assert.equal(view.id, 'renamed');
    assert.equal(view.getAttribute('id'), 'renamed');
    assert.equal(form.id, idControl);
    const methodControl = form.method;
    view.method = 'post';
    assert.equal(view.method, 'post');
    assert.equal(view.getAttribute('method'), 'post');
    assert.equal(form.method, methodControl);
    view.innerHTML = '<b>Updated</b>';
    assert.equal(view.children.length, 1);
    assert.equal((view.firstChild as Element).localName, 'b');
    view.textContent = 'Native text';
    assert.equal(view.innerHTML, 'Native text');
    assert.equal(form.textContent, textControl);
    assert.equal(Reflect.set(view, 'nodeType', 9), false);
    assert.equal(view.nodeType, 1);
  });

  it('supports foreign realms, detached documents, and adoption with cached views', () => {
    const document = documentWith('');
    const foreign = documentWith(markup('id'));
    const parsed = new foreign.defaultView.DOMParser().parseFromString(markup('name'), 'text/html');
    const detached = document.implementation.createHTMLDocument('detached');
    detached.body.innerHTML = markup('name');
    for (const source of [foreign, parsed, detached]) {
      const form = source.querySelector('form');
      assert.equal(form instanceof document.defaultView.HTMLFormElement, source === detached);
      if (source !== foreign) assert.equal(source.defaultView, null);
      shadow(form, source === foreign ? 'id' : 'name');
      const view = dom(form);
      assert.equal(view.ownerDocument, source);
      assert.equal(view.nodeType, 1);
      assert.equal(view.localName, 'form');
      view.setAttribute('data-realm', 'safe');
      assert.equal(view.getAttribute('data-realm'), 'safe');
      view.id = 'adopted';
      assert.equal(view.getAttribute('id'), 'adopted');
      assert.equal(document.adoptNode(form), form);
      document.body.appendChild(form);
      assert.equal(dom(form), view);
      assert.equal(view.ownerDocument, document);
      assert.equal(view.parentNode, document.body);
      assert.equal(document.body.lastChild, form);
    }
  });
});

describe('DOM safety', () => {
  const windows = [];
  function documentWith(html = '<main></main>') {
    const window = new JSDOM(html).window;
    windows.push(window);
    return window.document;
  }
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  it('rejects a multi-root replacement before changing the current root', () => {
    for (const input of ['<i></i><b></b>', ''])
      for (const kind of ['string', 'fragment']) {
        const document = documentWith('<main>Old</main>'),
          root = document.querySelector('main');
        const template = document.createElement('template');
        template.innerHTML = input;
        assert.throws(() => morph(root, kind === 'string' ? input : template.content), TypeError);
        assert.equal(document.body.firstChild, root);
        assert.equal(document.body.childNodes.length, 1);
        assert.equal(root.textContent, 'Old');
      }
    const document = documentWith('<main>Old</main>'),
      root = document.querySelector('main');
    assert.throws(() => morph(root, '<i></i><b></b>'), /one root/);
  });

  it('replaceContent removes every old child and inserts the incoming content', () => {
    const document = documentWith('<main><i>Keep</i><b>Remove</b></main>'),
      root = document.querySelector('main');
    const [first, second] = root.children;
    morph(root, '<strong>New</strong>', { contentOnly: true, replaceContent: (n) => n === root });
    assert.equal(first.parentNode, null);
    assert.equal(second.parentNode, null);
    assert.equal(root.innerHTML, '<strong>New</strong>');
  });

  it('skip preserves all nested private regions and marked descendants', () => {
    const document = documentWith(
      '<main data-morphin="false"><section data-private><b id="secret" data-morphin="true">Secret</b></section><b id="public" data-morphin="true">Old</b></main>',
    );
    const root = document.querySelector('main'),
      secret = root.querySelector('#secret');
    morph(
      root,
      '<main data-morphin="false"><section data-private><b id="secret" data-morphin="true">Changed</b></section><b id="public" data-morphin="true">New</b></main>',
      {
        skip: '[data-morphin="false"]',
      },
    );
    assert.equal(root.querySelector('#secret'), secret);
    assert.equal(secret.textContent, 'Secret');
    assert.equal(root.querySelector('#public').textContent, 'Old');
  });

  const regions = [
    { label: 'skip', options: (owner) => ({ skip: (node) => node === owner }), veto: false },
    {
      label: 'skipContent',
      options: (owner) => ({ skipContent: (node) => node === owner }),
      veto: false,
    },
    {
      label: 'skipContent with a beforeUpdate veto',
      options: (owner) => ({ skipContent: (node) => node === owner }),
      veto: true,
    },
  ];
  for (const { label, options, veto } of regions)
    for (const destinationFirst of [false, true]) {
      it(`${label} keeps keyed descendants with destination first=${destinationFirst}`, () => {
        const source = '<section id="source"><input id="field" value="client"></section>',
          destination = '<aside id="destination"></aside>';
        const document = documentWith(
          '<main>' + (destinationFirst ? destination + source : source + destination) + '</main>',
        );
        const root = document.querySelector('main'),
          owner = root.querySelector('section'),
          field = root.querySelector('input');
        const nextSource = '<section id="source"></section>',
          nextDestination = '<aside id="destination"><input id="field" value="server"></aside>';
        const calls = new Map();
        morph(
          root,
          '<main>' +
            (destinationFirst ? nextDestination + nextSource : nextSource + nextDestination) +
            '</main>',
          {
            ...options(owner),
            beforeUpdate(node): boolean | void {
              calls.set(node, (calls.get(node) ?? 0) + 1);
              if (veto) return node !== owner;
            },
          },
        );
        assert.equal(owner.querySelector('input'), field);
        assert.equal(field.value, 'client');
        assert.notEqual(root.querySelector('aside input'), field);
        assert.equal(root.querySelector<HTMLInputElement>('aside input').value, 'server');
        assert.ok([...calls.values()].every((count) => count === 1));
      });
    }

  it('keeps later unkeyed siblings when an incompatible sibling is inserted', () => {
    const document = documentWith('<main><input value="old"><button>Keep</button></main>'),
      root = document.querySelector('main');
    const [input, button] = root.children as HTMLCollectionOf<HTMLInputElement>;
    morph(root, '<strong>Inserted</strong><input value="new"><button>Keep</button>', {
      contentOnly: true,
    });
    assert.equal(root.children[1], input);
    assert.equal(root.children[2], button);
    assert.equal(input.value, 'new');
  });

  it('uses fragments as select and template children carriers', () => {
    const document = documentWith(
      '<select><option>Old</option></select><template><b>Old</b></template>',
    );
    const select = document.querySelector('select'),
      template = document.querySelector('template');
    assert.equal(
      morph(select, '<option>A</option><option selected>B</option>', { contentOnly: true }),
      select,
    );
    assert.equal(select.childNodes.length, 2);
    assert.equal(select.selectedIndex, 1);
    assert.equal(morph(template, '<strong>New</strong>', { contentOnly: true }), template);
    const nodes = [...template.content.childNodes];
    assert.equal(nodes.length, 1);
    assert.equal((nodes[0] as Element).localName, 'strong');
    assert.equal(nodes[0].textContent, 'New');
    assert.equal(template.childNodes.length, 0);
  });

  it('gives beforeUpdate templates rather than their content fragments', () => {
    const document = documentWith('<main><template><b>Old</b></template></main>'),
      root = document.querySelector('main'),
      template = root.querySelector('template');
    const seen = [];
    morph(root, '<main><template><b>New</b></template></main>', {
      beforeUpdate: (node) => {
        seen.push(node);
      },
    });
    assert.ok(seen.includes(template));
    assert.ok(seen.every((node) => node.nodeType !== 11));
    assert.equal(template.innerHTML, '<b>New</b>');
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
