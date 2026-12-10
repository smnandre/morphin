import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';
import { keepsNode, rule } from '../src/policy.ts';
import type { State } from '../src/registry.ts';

describe('preservation rules', () => {
  const windows = [];
  const documentWith = (markup) => {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  };
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });

  it('keeps skipped content opaque without borrowing keys outside its container', () => {
    const document = documentWith(
      '<aside><p id="outside">Outside</p></aside><main data-morphin="false"><p data-morphin="true">Old</p></main>',
    );
    const root = document.querySelector('main'),
      original = root.firstChild,
      outside = document.querySelector('#outside');
    const template = document.createElement('template');
    template.innerHTML = '<p id="outside" data-morphin="true">Updated</p>';
    morph(root, template.content, { contentOnly: true });
    assert.equal(outside.parentNode, document.querySelector('aside'));
    assert.equal(outside.textContent, 'Outside');
    assert.equal(root.firstChild, original);
    assert.equal(original.textContent, 'Old');
  });

  it('preserves anonymous skipped regions and all descendants', () => {
    for (const marker of ['data-morphin="false"']) {
      const document = documentWith(
        `<main><section ${marker}><p>Keep</p><b data-morphin="true">Old</b></section><p>Old</p></main>`,
      );
      const root = document.querySelector('main'),
        kept = root.querySelector('p'),
        nested = root.querySelector('b');
      morph(
        root,
        `<section ${marker}><p>Changed</p><b data-morphin="true">New</b></section><p>New</p>`,
        { contentOnly: true },
      );
      assert.equal(kept.textContent, 'Keep');
      assert.equal(nested.textContent, 'Old');
      assert.equal(root.lastChild.textContent, 'New');
      assert.equal(root.querySelector('b'), nested);
    }
  });

  it('updates anonymous text, comments and namespaced attributes without replacing nodes', () => {
    const document = documentWith(
      '<main><article class="old">One<!--old--><svg><use></use></svg></article><article>Two</article></main>',
    );
    const root = document.querySelector('main'),
      first = root.firstChild,
      text = first.firstChild,
      comment = text.nextSibling;
    const incoming = root.cloneNode(true) as Element;
    (incoming.firstChild as Element).className = 'new';
    (incoming.firstChild.firstChild as Text).data = 'Two';
    (incoming.firstChild.childNodes[1] as Comment).data = 'new';
    incoming.querySelector('use').setAttributeNS('urn:test', 'test:href', 'new');
    incoming.lastChild.textContent = 'One';
    morph(root, incoming.childNodes, { contentOnly: true });
    assert.equal(root.innerHTML, incoming.innerHTML);
    assert.equal(root.firstChild, first);
    assert.equal(first.firstChild, text);
    assert.equal(text.nextSibling, comment);
  });

  it('rechecks skipped regions introduced by a previous anonymous update', () => {
    const document = documentWith(
      '<main><section><p>Old</p><b data-morphin="true">Old</b></section></main>',
    );
    const root = document.querySelector('main');
    morph(
      root,
      '<section data-morphin="false"><p>First</p><b data-morphin="true">First</b></section>',
      { contentOnly: true },
    );
    assert.equal(root.querySelector('p').textContent, 'First');
    morph(
      root,
      '<section data-morphin="false"><p>Second</p><b data-morphin="true">Second</b></section>',
      { contentOnly: true },
    );
    assert.equal(root.querySelector('p').textContent, 'First');
    assert.equal(root.querySelector('b').textContent, 'First');
  });

  it('honors skipped regions introduced synchronously by custom elements', () => {
    for (const marker of ['data-morphin']) {
      const document = documentWith(
        '<main><boundary-flip data-update="old"></boundary-flip><section><p>Keep</p><b data-morphin="true">Old</b></section></main>',
      );
      const root = document.querySelector('main'),
        section = root.querySelector('section');
      document.defaultView.customElements.define(
        'boundary-flip',
        class extends document.defaultView.HTMLElement {
          static observedAttributes = ['data-update'];
          attributeChangedCallback(name, old, value) {
            if (value === 'new') section.setAttribute(marker, 'false');
          }
        },
      );
      morph(
        root,
        '<boundary-flip data-update="new"></boundary-flip><section><p>Changed</p><b data-morphin="true">New</b></section>',
        { contentOnly: true },
      );
      assert.equal(section.hasAttribute(marker), true);
      assert.equal(section.querySelector('p').textContent, 'Keep');
      assert.equal(section.querySelector('b').textContent, 'Old');
    }
  });

  it('retains a descendant moved into a new keyed subtree among new identities', () => {
    for (const destinationFirst of [false, true]) {
      const source = '<section id="source"><input id="moving" value="old"></section>';
      const destination = '<aside id="destination"></aside>';
      const document = documentWith(
        '<main>' + (destinationFirst ? destination + source : source + destination) + '</main>',
      );
      const root = document.querySelector('main'),
        field = root.querySelector('input');
      const template = document.createElement('template');
      const target =
        '<aside id="destination"><fieldset id="new-row"><label id="new-label">Label</label><div id="new-wrapper"><input id="moving" value="new"></div></fieldset></aside>';
      const empty = '<section id="source"></section>';
      template.innerHTML = destinationFirst ? target + empty : empty + target;
      const markup = template.innerHTML;

      morph(root, template.content, { contentOnly: true });

      assert.equal(root.querySelector('#new-wrapper input'), field);
      assert.equal(field.value, 'new');
      assert.equal(root.innerHTML, markup);
      assert.equal(template.innerHTML, markup);
    }
  });

  it('moves a node between parents using a custom key function or attribute name', () => {
    for (const key of [(node) => node.getAttribute?.('data-key'), 'data-key']) {
      const document = documentWith(
        '<main><section><input data-key="field" value="old"></section><aside></aside></main>',
      );
      const root = document.querySelector('main'),
        field = root.querySelector('input');
      morph(
        root,
        '<main><section></section><aside><input data-key="field" value="new"></aside></main>',
        { key },
      );
      assert.equal(root.querySelector('aside input'), field);
      assert.equal(field.value, 'new');
    }
  });

  it('indexes identities inside ordinary marked regions for cross-parent moves', () => {
    const document = documentWith(
      '<main><section data-morphin="true"><input id="field" value="old"></section><aside></aside></main>',
    );
    const root = document.querySelector('main'),
      field = root.querySelector('input');
    morph(
      root,
      '<section data-morphin="true"></section><aside><input id="field" value="new"></aside>',
      { contentOnly: true },
    );
    assert.equal(root.querySelector('aside input'), field);
    assert.equal(field.value, 'new');
  });

  it('treats duplicate text-only IDs as ambiguous instead of matching by position', () => {
    const document = documentWith('<ul><li id="duplicate">A</li><li id="duplicate">B</li></ul>');
    const list = document.querySelector('ul'),
      old = [...list.children];
    morph(list, '<li id="duplicate">C</li><li id="duplicate">D</li>', { contentOnly: true });
    assert.equal(list.innerHTML, '<li id="duplicate">C</li><li id="duplicate">D</li>');
    assert.ok(old.every((node) => node.parentNode === null));
  });

  it('reads a non-enumerable option', () => {
    const document = documentWith('<main><button data-k="a">Old</button></main>');
    const root = document.querySelector('main'),
      button = root.firstChild;
    const options = Object.defineProperty({}, 'key', { value: 'data-k' });
    morph(root, '<main><b>New</b><button data-k="a">Old</button></main>', options);
    assert.equal(root.lastChild, button);
  });

  it('reads a non-enumerable option with contentOnly', () => {
    const document = documentWith('<main><p class="client">Client</p></main>');
    const root = document.querySelector('main'),
      kept = root.firstChild;
    const options = Object.defineProperty({ contentOnly: true }, 'keepMissing', {
      value: '.client',
    });
    morph(root, '<b>New</b>', options);
    assert.equal(kept.parentNode, root);
    assert.equal(root.querySelector('b').textContent, 'New');
  });

  it('reads skip and skipContent rules inherited through the options prototype', () => {
    const document = documentWith('<main><section data-private><p>Client</p></section></main>');
    const root = document.querySelector('main'),
      privateNode = root.querySelector('p');
    const boundary = Object.create({ skip: '[data-private]' });
    morph(root, '<main><section data-private><p>Server</p></section></main>', boundary);
    assert.equal(root.querySelector('p'), privateNode);
    assert.equal(privateNode.textContent, 'Client');

    root.innerHTML = '<section><i id="private">Old</i></section><aside></aside>';
    const old = root.querySelector('i');
    const indexing = Object.create({ skipContent: (node) => node.localName === 'section' });
    morph(root, '<main><section></section><aside><i id="private">New</i></aside></main>', indexing);
    assert.notEqual(root.querySelector('aside i'), old);
    assert.equal(root.querySelector('aside i').textContent, 'New');
  });

  it('replaces children with replaceContent rather than retaining compatible nodes', () => {
    const document = documentWith('<main><p>Old</p></main>');
    const root = document.querySelector('main'),
      old = root.firstChild;
    morph(root, '<p>New</p>', { contentOnly: true, replaceContent: (node) => node === root });
    assert.notEqual(root.firstChild, old);
    assert.equal(root.innerHTML, '<p>New</p>');
    assert.equal(old.parentNode, null);
  });

  it('retains keepMissing nodes and removes the others when the incoming content is empty', () => {
    const document = documentWith('<main><p id="keep">Keep</p><b>Remove</b></main>');
    const root = document.querySelector('main'),
      [keep, remove] = root.children;
    morph(root, '', { contentOnly: true, keepMissing: '#keep' });
    assert.deepEqual([...root.childNodes], [keep]);
    assert.equal(remove.parentNode, null);
  });

  it('beforeUpdate copying the value attribute into incoming, with keepValue, preserves both the attribute and dirty live value', () => {
    const document = documentWith('<input value="initial" class="old">');
    const input = document.querySelector('input');
    input.value = 'typed';
    morph(input, '<input value="server" class="new">', {
      beforeUpdate: (node, next) => {
        next.setAttribute('value', node.getAttribute('value'));
      },
      keepValue: true,
    });
    assert.equal(input.value, 'typed');
    assert.equal(input.getAttribute('value'), 'initial');
    assert.equal(input.className, 'new');
  });

  it('retains attribute names and namespaces with an update hook', () => {
    const document = documentWith(
      '<main><button @click="old"></button><svg><use></use></svg></main>',
    );
    const root = document.querySelector('main'),
      incoming = root.cloneNode(true) as Element;
    incoming.querySelector('button').setAttributeNode(document.createAttribute('data-new'));
    incoming.querySelector('button').getAttributeNode('@click').value = 'new';
    const attr = document.createAttributeNS(null, 'CamelCase');
    attr.value = 'new';
    incoming.querySelector('button').setAttributeNodeNS(attr);
    root.querySelector('use').setAttributeNS('urn:test', 'old:href', 'old');
    incoming.querySelector('use').setAttributeNS('urn:test', 'new:href', 'new');
    morph(root, incoming, { beforeUpdate: () => {} });
    assert.equal(root.querySelector('button').getAttribute('@click'), 'new');
    assert.equal(
      root.querySelector('button').getAttributeNodeNS(null, 'CamelCase').name,
      'CamelCase',
    );
    assert.equal(root.querySelector('use').getAttributeNodeNS('urn:test', 'href').name, 'new:href');
    assert.equal(root.querySelector('use').getAttributeNS('urn:test', 'href'), 'new');
  });

  it('retains existing attribute objects and updates qualified names with equal values', () => {
    for (const options of [undefined, { beforeUpdate: () => {} }]) {
      const document = documentWith(
        '<main><button class="old"></button><svg><use></use></svg></main>',
      );
      const root = document.querySelector('main'),
        button = root.querySelector('button');
      const attr = button.getAttributeNode('class'),
        incoming = root.cloneNode(true) as Element;
      incoming.querySelector('button').className = 'new';
      root.querySelector('use').setAttributeNS('urn:test', 'old:href', 'same');
      // A prefix-only change is invisible to isEqualNode; the sibling class change keeps <use> on the diff path.
      root.querySelector('use').setAttribute('class', 'old');
      incoming.querySelector('use').setAttributeNS('urn:test', 'new:href', 'same');
      incoming.querySelector('use').setAttribute('class', 'new');
      morph(root, incoming, options);
      assert.equal(button.getAttributeNode('class'), attr);
      assert.equal(attr.value, 'new');
      assert.equal(
        root.querySelector('use').getAttributeNodeNS('urn:test', 'href').name,
        'new:href',
      );
      assert.equal(root.querySelector('use').getAttributeNS('urn:test', 'href'), 'same');
    }
  });

  it('treats a prefix-only attribute change in an otherwise identical subtree as unchanged', () => {
    for (const options of [undefined, { beforeUpdate: () => {} }]) {
      const document = documentWith('<main><p id="key">Text</p><svg><use></use></svg></main>');
      const root = document.querySelector('main'),
        incoming = root.cloneNode(true) as Element;
      root.querySelector('use').setAttributeNS('urn:test', 'old:href', 'same');
      incoming.querySelector('use').setAttributeNS('urn:test', 'new:href', 'same');
      morph(root, incoming, options);
      assert.equal(
        root.querySelector('use').getAttributeNodeNS('urn:test', 'href').name,
        'old:href',
      );
    }
  });
});

describe('policy helpers', () => {
  const windows = [];
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });
  function main(markup) {
    const window = new JSDOM('').window;
    windows.push(window);
    const element = window.document.createElement('main');
    element.innerHTML = markup;
    return element;
  }
  const state = (options) =>
    ({
      _nodes: new Map(),
      _beforeUpdate: options.beforeUpdate,
      _keepMissing: options.keepMissing,
    }) as unknown as State;

  it('allows updates without hooks', () => {
    const current = main('<p>A</p>'),
      node = current.firstChild;
    morph(current, '<p>B</p>', { contentOnly: true });
    assert.equal(current.firstChild, node);
    assert.equal(node.textContent, 'B');
  });

  it('asks the update hook once per element and honors false only', () => {
    for (const result of [false, 0, undefined]) {
      const current = main('<p>A</p>'),
        node = current.firstChild,
        calls = [];
      morph(current, '<p>B</p>', {
        contentOnly: true,
        beforeUpdate: (n, t) => {
          calls.push([n, t]);
          return result as boolean | void;
        },
      });
      assert.equal(calls.length, 1);
      assert.equal(calls[0][0], node);
      assert.equal(calls[0][1].textContent, 'B');
      assert.equal(current.firstChild, node);
      assert.equal(node.textContent, result === false ? 'A' : 'B');
    }
  });

  it('asks keepMissing once per kept element, never about text', () => {
    const current = main('<p>Kept</p>Text'),
      calls = [];
    const s = state({
      keepMissing: (n) => {
        calls.push(n);
        return true;
      },
    });
    assert.equal(keepsNode(current.firstChild, s), true);
    assert.equal(keepsNode(current.firstChild, s), true);
    assert.equal(keepsNode(current.lastChild, s), false);
    assert.deepEqual(calls, [current.firstChild]);
    assert.equal(keepsNode(current.firstChild, state({})), false);
  });

  it('turns a selector or a function into an element predicate, and nothing into null', () => {
    const current = main('<p class="keep">A</p><p>B</p>Text'),
      [kept, other] = current.children,
      text = current.lastChild;
    const selector = rule('.keep');
    assert.equal(selector(kept), true);
    assert.equal(selector(other), false);
    assert.equal(selector(text), false);
    const calls = [];
    const predicate = rule((element) => {
      calls.push(element);
      return element === other;
    });
    assert.equal(predicate(kept), false);
    assert.equal(predicate(other), true);
    assert.equal(predicate(text), false);
    assert.equal(predicate(current.ownerDocument.createDocumentFragment()), false);
    assert.deepEqual(calls, [kept, other]);
    assert.equal(rule(undefined), null);
    assert.equal(rule(null), null);
  });
});

describe('update vetoes', () => {
  // End-to-end rules of update vetoes: an element vetoed by beforeUpdate is left as it is, and so is the
  // content of a skipContent element; hooks run at most once per node, parents first. A keyed node inside
  // a vetoed element still follows its key elsewhere, unless skip or skipContent leaves that region out
  // of identity matching.
  const contentOnly = (container, incoming, options) =>
    morph(container, incoming, { ...options, contentOnly: true });

  const windows = [];
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });
  function root(markup) {
    const window = new JSDOM('').window;
    windows.push(window);
    const main = window.document.createElement('main');
    main.innerHTML = markup;
    window.document.body.append(main);
    return main;
  }

  const variants = [
    {
      label: 'a beforeUpdate veto lets a keyed descendant leave its element',
      veto: true,
      skip: false,
    },
    {
      label: 'a beforeUpdate veto with skipContent keeps a keyed descendant in its element',
      veto: true,
      skip: true,
    },
    { label: 'skipContent keeps a keyed descendant in its element', veto: false, skip: true },
  ];
  for (const { label, veto, skip } of variants)
    for (const sourceFirst of [false, true])
      for (const destinationFirst of [false, true]) {
        it(`${label} (source first: ${sourceFirst}, destination first: ${destinationFirst})`, () => {
          const source =
              '<section id="source" class="old"><div><i id="moving">Old</i></div></section>',
            destination = '<aside id="destination"></aside>';
          const current = root(sourceFirst ? source + destination : destination + source);
          const sourceNode = current.querySelector('section'),
            moving = current.querySelector('i');
          const empty = '<section id="source" class="new"></section>',
            filled = '<aside id="destination"><i id="moving">New</i></aside>';
          const calls = [];
          contentOnly(current, destinationFirst ? filled + empty : empty + filled, {
            beforeUpdate: (node, target): boolean | void => {
              calls.push([node, target]);
              if (veto) return node !== sourceNode;
            },
            skipContent: skip ? (node) => node === sourceNode : undefined,
          });
          const placed = current.querySelector('aside i');
          assert.equal(placed.textContent, 'New');
          if (skip) {
            assert.equal(moving.parentNode.parentNode, sourceNode);
            assert.equal(moving.textContent, 'Old');
            assert.notEqual(placed, moving);
          } else assert.equal(placed, moving);
          assert.equal(sourceNode.className, veto ? 'old' : 'new');
          assert.equal(calls.filter(([node]) => node === sourceNode).length, 1);
        });
      }

  it('beforeUpdate pairs an unkeyed wrapper after an incompatible insertion before vetoing it', () => {
    const current = root(
      '<aside id="destination"></aside><article><section><i id="moving">Old</i></section></article>',
    );
    const wrapper = current.querySelector('section'),
      moving = current.querySelector('i'),
      calls = [];
    contentOnly(
      current,
      '<aside id="destination"><i id="moving">New</i></aside><nav></nav><article><section title="t"></section></article>',
      {
        beforeUpdate: (node, target) => {
          calls.push([node, target]);
          return node !== wrapper;
        },
      },
    );
    assert.equal(current.querySelector('aside i'), moving);
    assert.equal(moving.textContent, 'New');
    const [, target] = calls.find(([node]) => node === wrapper);
    assert.equal(target.localName, 'section');
    assert.equal(target.getAttribute('title'), 't');
  });

  for (const veto of [false, true])
    it(`skipContent${veto ? ' with a beforeUpdate veto' : ''} keeps keyed nodes inside a nested template`, () => {
      const current = root(
        '<aside id="destination"></aside><template id="source"><template><i id="moving">Old</i></template></template>',
      );
      const source = current.querySelector('template'),
        nested = source.content.firstChild as HTMLTemplateElement,
        moving = nested.content.firstChild;
      contentOnly(
        current,
        '<aside id="destination"><i id="moving">New</i></aside><template id="source"><template title="t"></template></template>',
        {
          beforeUpdate: veto ? (node) => node !== nested : undefined,
          skipContent: (node) => node === nested,
        },
      );
      assert.equal(nested.getAttribute('title'), veto ? null : 't');
      assert.equal(moving.parentNode, nested.content);
      assert.equal(moving.textContent, 'Old');
      assert.equal(current.querySelector('aside i').textContent, 'New');
      assert.notEqual(current.querySelector('aside i'), moving);
    });

  it('moves a keyed node out of an allowed source that is morphed later', () => {
    const current = root(
      '<aside id="destination"></aside><section id="source"><i id="moving">Old</i></section>',
    );
    const moving = current.querySelector('i'),
      seen = [];
    contentOnly(
      current,
      '<aside id="destination"><i id="moving">New</i></aside><section id="source"></section>',
      {
        beforeUpdate: (node) => {
          seen.push(node);
        },
      },
    );
    assert.equal(current.querySelector('aside i'), moving);
    assert.equal(moving.textContent, 'New');
    assert.equal(current.querySelector('section').childNodes.length, 0);
    assert.equal(
      current.innerHTML,
      '<aside id="destination"><i id="moving">New</i></aside><section id="source"></section>',
    );
  });

  it('moves a keyed node out of a source that is removed', () => {
    const current = root(
      '<aside id="destination"></aside><section><i id="moving">Old</i></section>',
    );
    const moving = current.querySelector('i');
    contentOnly(current, '<aside id="destination"><i id="moving">New</i></aside>', {
      beforeUpdate: () => {},
    });
    assert.equal(current.querySelector('i'), moving);
    assert.equal(current.innerHTML, '<aside id="destination"><i id="moving">New</i></aside>');
  });

  it('moves a match vetoed by its own decision to its incoming spot without updating it', () => {
    const current = root(
      '<aside id="destination"></aside><section><i id="moving">Old</i></section>',
    );
    const moving = current.querySelector('i');
    contentOnly(
      current,
      '<aside id="destination"><i id="moving">New</i></aside><section></section>',
      { beforeUpdate: (node) => node !== moving },
    );
    assert.equal((moving.parentNode as Element).localName, 'aside');
    assert.equal(moving.textContent, 'Old');
    assert.equal(current.querySelectorAll('i').length, 1);
  });

  it('keeps a vetoed root and consults no hook below it', () => {
    const current = root('<section><i id="moving">Old</i></section>');
    const section = current.firstChild as Element,
      updates = [];
    morph(section, '<section class="new"><i id="moving">New</i></section>', {
      beforeUpdate: (node, target) => {
        updates.push([node, target]);
        return false;
      },
      keepMissing: () => {
        throw Error('keep hook under veto');
      },
    });
    assert.equal(updates.length, 1);
    assert.equal(updates[0][0], section);
    assert.equal(section.outerHTML, '<section><i id="moving">Old</i></section>');
  });

  it('evaluates hooks parent-first and at most once per node', () => {
    const current = root(
      '<section id="source"><i id="moving">Old</i></section><aside id="destination"><b>Old</b></aside>',
    );
    const calls = [];
    contentOnly(
      current,
      '<aside id="destination"><i id="moving">New</i><b>New</b></aside><section id="source" class="n"></section>',
      {
        beforeUpdate: (node, target) => calls.push(['update', node, target]),
      },
    );
    const nodes = calls.map(([, node]) => node);
    assert.equal(new Set(nodes).size, nodes.length, 'update hooks repeat a node');
    for (const [type, node] of calls) {
      for (let parent = node.parentNode; parent && parent !== current; parent = parent.parentNode)
        assert.ok(
          calls.findIndex(([kind, n]) => kind === type && n === parent) <
            calls.findIndex(([kind, n]) => kind === type && n === node),
          'parent after child',
        );
    }
    assert.equal(
      current.innerHTML,
      '<aside id="destination"><i id="moving">New</i><b>New</b></aside><section id="source" class="n"></section>',
    );
  });

  it('keeps positional pairing of later siblings when an incoming node has no compatible match', () => {
    const current = root('<p>A</p><section>B</section>');
    const [p, section] = current.children,
      seen = [];
    contentOnly(current, '<p>A2</p><aside>New</aside><section>B2</section>', {
      beforeUpdate: (node, target) => {
        seen.push([node, target]);
      },
    });
    assert.equal(current.children[0], p);
    assert.equal(current.children[2], section);
    assert.equal(current.innerHTML, '<p>A2</p><aside>New</aside><section>B2</section>');
    assert.equal(seen.find(([node]) => node === section)[1].localName, 'section');
  });

  it('consults keepMissing once per node and leaves kept nodes unhooked and unpaired', () => {
    const current = root(
      '<p data-keep>Client</p><p>Server</p><section id="gone"><b></b></section>',
    );
    const [kept, matched] = current.children,
      keeps = [],
      seen = [];
    contentOnly(current, '<p>Server 2</p><aside></aside>', {
      keepMissing: (node) => {
        keeps.push(node);
        return node === kept;
      },
      beforeUpdate: (node) => {
        seen.push(node);
      },
    });
    assert.equal(new Set(keeps).size, keeps.length);
    assert.equal(kept.textContent, 'Client');
    assert.equal(kept.parentNode, current);
    assert.equal(matched.textContent, 'Server 2');
    assert.equal(seen.includes(kept), false);
    assert.equal(current.querySelector('#gone'), null);
  });

  it('does not consult skipContent on text or comment nodes', () => {
    const current = root('<p>Old<!--old--></p>');
    const children = [];
    contentOnly(current, '<p>New<!--new--></p>', {
      skipContent: (node) => {
        children.push(node);
        return false;
      },
    });
    assert.ok(children.every((node) => node.nodeType === 1));
    assert.equal(current.innerHTML, '<p>New<!--new--></p>');
  });

  it('keeps form views out of rules while skipContent keeps keyed nodes under a form', () => {
    const current = root('<form id="form"><section><i id="moving">Old</i></section></form>');
    const form = current.firstChild as Element,
      moving = form.querySelector('i');
    for (const member of ['nodeType', 'localName', 'namespaceURI', 'childNodes', 'parentNode'])
      Object.defineProperty(form, member, {
        value: current.ownerDocument.createElement('input'),
        configurable: true,
      });
    const seen = [];
    contentOnly(current, '<form id="form"><section></section></form><i id="moving">New</i>', {
      skipContent: (node) => {
        seen.push(node);
        return node === form;
      },
    });
    assert.ok(seen.includes(form));
    assert.ok(
      seen.every(
        (node) => node === current || node === form || node.ownerDocument === current.ownerDocument,
      ),
    );
    assert.equal(form.querySelector('i'), moving);
    assert.equal(moving.textContent, 'Old');
  });

  it('beforeUpdate still protects a vetoed source when a callback moves nodes during the morph', () => {
    const current = root(
      '<section id="source"><i id="moving">Old</i></section><aside id="destination"></aside>',
    );
    const source = current.firstChild as Element,
      destination = current.lastChild as Element,
      moving = source.firstChild;
    contentOnly(
      current,
      '<section id="source"></section><aside id="destination"><i id="moving">New</i></aside>',
      {
        beforeUpdate: (node) => {
          if (node === source && moving.parentNode === source) destination.append(moving);
          return node !== source;
        },
      },
    );
    assert.equal(current.querySelectorAll('#moving').length, 1);
    assert.equal(current.querySelector('#moving').textContent, 'New');
  });

  it('consults skip on current elements when current and incoming share raw nodes', () => {
    const current = root(
      '<section data-morphin="false"><article data-morphin="true"><i>Old</i></article></section>',
    );
    const section = current.firstChild,
      nested = current.querySelector('article'),
      text = nested.firstChild.firstChild,
      calls = [];
    morph(current, current, {
      skip: (node) => {
        calls.push(node);
        return node.getAttribute?.('data-morphin') === 'false';
      },
    });
    assert.ok(calls.includes(section));
    assert.equal(current.querySelector('article'), nested);
    assert.equal(nested.firstChild.firstChild, text);
    assert.equal(nested.textContent, 'Old');
  });
});

describe('removal vetoes', () => {
  const windows = [];
  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
  });
  function fixture(markup) {
    const window = new JSDOM('<main>' + markup + '</main>').window;
    windows.push(window);
    return { window, root: window.document.querySelector('main') };
  }
  function incoming(root, html) {
    const next = root.cloneNode(false);
    next.innerHTML = html;
    return next;
  }

  for (const keyed of [false, true]) {
    it(`vetoes ${keyed ? 'deferred keyed' : 'immediate unkeyed'} removal without disconnecting`, () => {
      const { window, root } = fixture(
        '<client-owned>Client</client-owned>' + (keyed ? '<b id="anchor">Before</b>' : ''),
      );
      const events = [];
      window.customElements.define(
        'client-owned',
        class extends window.HTMLElement {
          connectedCallback() {
            events.push('connected');
          }
          disconnectedCallback() {
            events.push('disconnected');
          }
        },
      );
      const kept = root.firstChild as Element;
      events.length = 0;
      if (keyed) kept.id = 'client';
      const calls = [];
      morph(root, incoming(root, keyed ? '<b id="anchor">After</b>' : ''), {
        beforeRemove(node) {
          assert.equal(node.isConnected, true);
          calls.push(node);
          return node !== kept;
        },
      });
      assert.equal(kept.parentNode, root);
      assert.equal(kept.isConnected, true);
      assert.deepEqual(events, []);
      assert.deepEqual(calls, [kept]);
      if (keyed) assert.equal(root.lastChild.textContent, 'After');
    });
  }

  it('does not exclude an unkeyed skipped node from matching incoming content', () => {
    const { root } = fixture('<aside data-client>Client</aside>');
    const kept = root.firstChild;
    const calls = [];
    morph(root, incoming(root, '<aside data-client>Server</aside>'), {
      skip: '[data-client]',
      beforeRemove(node) {
        calls.push(node);
        return false;
      },
    });
    assert.deepEqual([...root.childNodes], [kept]);
    assert.equal(kept.textContent, 'Client');
    assert.deepEqual(calls, []);
  });

  it('reports text and comments before directly removing them', () => {
    const { root } = fixture('Text<!--comment--><b>Remove</b>');
    const [text, comment, element] = root.childNodes;
    const calls = [];
    morph(root, incoming(root, ''), {
      beforeRemove(node) {
        assert.equal(node.parentNode, root);
        calls.push(node);
        return node.nodeType === 1;
      },
    });
    assert.deepEqual(calls, [text, comment, element]);
    assert.deepEqual([...root.childNodes], [text, comment]);
  });

  it('allows removal when beforeRemove returns undefined or true', () => {
    for (const decision of [undefined, true]) {
      const { root } = fixture('<aside>Remove</aside>');
      const removed = root.firstChild;
      let calls = 0;
      morph(root, incoming(root, ''), {
        beforeRemove(node) {
          assert.equal(node, removed);
          assert.equal(node.isConnected, true);
          calls++;
          return decision;
        },
      });
      assert.equal(calls, 1);
      assert.equal(root.childNodes.length, 0);
    }
  });

  it('does not veto explicit replaceContent reconstruction', () => {
    const { root } = fixture('<section><input id="field" value="before"></section>');
    const field = root.querySelector('input');
    const calls = [];
    morph(root, incoming(root, '<section><input id="field" value="after"></section>'), {
      replaceContent: 'section',
      beforeRemove(node) {
        calls.push(node);
        return false;
      },
    });
    assert.notEqual(root.querySelector('input'), field);
    assert.equal(root.querySelector('input').value, 'after');
    assert.deepEqual(calls, []);
  });

  it('reports a removed ancestor rather than every descendant removed with it', () => {
    const { root } = fixture('<section><aside>Client</aside></section>');
    const section = root.firstChild;
    const descendant = section.firstChild;
    const calls = [];
    morph(root, incoming(root, ''), {
      beforeRemove(node) {
        calls.push(node);
        return node !== descendant;
      },
    });
    assert.deepEqual(calls, [section]);
    assert.equal(descendant.isConnected, false);
  });

  it('propagates a beforeRemove error before detaching its node', () => {
    const { root } = fixture('<aside>Client</aside>');
    const kept = root.firstChild;
    assert.throws(
      () =>
        morph(root, incoming(root, ''), {
          beforeRemove() {
            throw new Error('stop removal');
          },
        }),
      /stop removal/,
    );
    assert.equal(kept.parentNode, root);
    assert.equal(kept.isConnected, true);
  });

  it('does not report keyed nodes that move into another parent', () => {
    const { root } = fixture(
      '<section id="source"><input id="field" value="before"></section><aside id="destination"></aside>',
    );
    const field = root.querySelector('input');
    const calls = [];
    morph(
      root,
      incoming(
        root,
        '<section id="source"></section><aside id="destination"><input id="field" value="after"></aside>',
      ),
      {
        beforeRemove(node) {
          calls.push(node);
          return false;
        },
      },
    );
    assert.equal(root.querySelector('#destination input'), field);
    assert.equal(field.value, 'after');
    assert.deepEqual(calls, []);
  });
});

describe('opaque regions during reconciliation', () => {
  const windows = [];
  function documentWith(markup = '<!doctype html><html><body></body></html>') {
    const window = new JSDOM(markup).window;
    windows.push(window);
    return window.document;
  }

  afterEach(() => {
    for (const window of windows.splice(0)) window.close();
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
});
