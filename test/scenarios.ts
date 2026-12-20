// Shared by source/package tests and managed browsers. Assert state and identity, not only markup.
const html = 'http://www.w3.org/1999/xhtml';
const svg = 'http://www.w3.org/2000/svg';
const xlink = 'http://www.w3.org/1999/xlink';
const check = (condition, message) => {
  if (!condition) throw Error(message);
};
const root = (document, markup) => {
  const template = document.createElement('template');
  template.innerHTML = markup;
  return template.content.firstChild;
};

export const scenarios = [
  {
    name: 'attribute policies and insertion vetoes compose inside an island',
    run({ document, morph }) {
      const current = root(
        document,
        '<main data-morphin="false"><article live id="a"><div private class="old"><code>old</code></div><b open class="old">old</b></article><aside>private</aside></main>',
      );
      const article = current.firstChild;
      const code = article.querySelector('code');
      const added = [];
      morph(
        current,
        '<article live id="a"><div class="new"><code>new</code></div><b class="new">new</b><i>hide</i><em>show</em></article>',
        {
          contentOnly: true,
          islands: '[live]',
          skipAttributes: '[private]',
          keepAttributes: ['open'],
          beforeAdd(node) {
            added.push(node.nodeName);
            return node.nodeName !== 'I';
          },
        },
      );
      check(current.firstChild === article, 'lost island');
      check(article.firstChild.className === 'old', 'lost private attributes');
      check(article.querySelector('code') === code, 'lost code identity');
      check(article.querySelector('b.new[open]'), 'attribute filtering failed');
      check(added.join(',') === 'I,EM', 'unexpected hook sequence');
      check(current.textContent === 'newnewshowprivate', 'unexpected contents');
    },
  },
  {
    name: 'only marked keyed islands update in place across changed private wrappers',
    run({ document, morph }) {
      const current = root(
        document,
        '<main data-morphin="false"><article><input value="old"><b id="a" data-live>A</b><b id="b" data-live>B</b></article></main>',
      );
      const wrapper = current.firstChild;
      const field = wrapper.firstChild;
      field.value = 'draft';
      const a = field.nextSibling;
      const b = a.nextSibling;
      const input =
        '<aside><b id="b" data-live>B2</b><b id="a" data-live>A2</b><b id="c" data-live>C</b></aside>';
      morph(current, input, { contentOnly: true, islands: null });
      check(a.textContent === 'A' && b.textContent === 'B', 'null enabled islands');
      morph(current, input, { contentOnly: true, islands: '[data-live]' });
      check(current.firstChild === wrapper && field.value === 'draft', 'private state changed');
      check(
        field.nextSibling === a && a.nextSibling === b && !b.nextSibling,
        'islands moved or inserted',
      );
      check(
        a.textContent === 'A2' && b.textContent === 'B2',
        'keys did not select the right islands',
      );
    },
  },
  {
    name: 'islands reject missing markers, missing keys, changed keys and incompatible elements',
    run({ document, morph }) {
      const current = root(
        document,
        '<main data-morphin="false"><b id="a" live>A</b><b id="b">B</b><b live>C</b><b id="d" live>D</b><b id="e" live>E</b><b id="f" live>F</b></main>',
      );
      const original = current.innerHTML;
      morph(
        current,
        '<b id="a">new</b><b id="b" live>new</b><b live>new</b><b id="x" live>new</b><i id="e" live>new</i>',
        { contentOnly: true, islands: '[live]' },
      );
      check(current.innerHTML === original, 'unmatched island changed');
    },
  },
  {
    name: 'island keys are local to a skipped boundary and preserve descendant identity',
    run({ document, morph }) {
      const markup = (value) =>
        '<main><div private><b live data-k="same"><i data-k="child">' +
        value +
        '</i></b></div><div private><b live data-k="same">other</b></div><i data-k="child">outside</i></main>';
      const current = root(document, markup('old'));
      const child = current.querySelector('i');
      const outside = current.lastChild;
      morph(current, markup('new').replace('other', 'updated'), {
        key: 'data-k',
        skip: '[private]',
        islands: '[live]',
        onWarning: () => {
          throw Error('local keys shared a registry');
        },
      });
      check(
        current.querySelector('i') === child && child.textContent === 'new',
        'child lost identity',
      );
      check(
        current.lastChild === outside && current.textContent === 'newupdatedoutside',
        'key escaped boundary',
      );
    },
  },
  {
    name: 'reentrant string morphs do not share an in-use parser',
    run({ document, morph }) {
      const current = document.createElement('main');
      const nested = document.createElement('aside');
      document.body.append(current, nested);
      const win = document.defaultView;
      const name = 'morphin-parser-lease';
      if (!win.customElements.get(name)) {
        win.customElements.define(
          name,
          class extends win.HTMLElement {
            connectedCallback() {
              morph(nested, '<aside>Nested response</aside>');
            }
          },
        );
      }
      morph(
        current,
        '<main><morphin-parser-lease></morphin-parser-lease><b>Outer response</b></main>',
      );
      check(nested.textContent === 'Nested response', 'nested update did not run');
      check(
        current.lastElementChild?.textContent === 'Outer response',
        'nested markup displaced outer markup',
      );
    },
  },
  {
    name: 'attribute reactions can affect later attributes in the same pass',
    run({ document, morph }) {
      const win = document.defaultView;
      const name = 'morphin-attribute-reaction';
      if (!win.customElements.get(name)) {
        win.customElements.define(
          name,
          class extends win.HTMLElement {
            static observedAttributes = ['data-a'];
            attributeChangedCallback(_name, before, after) {
              if (before && before !== after) this.setAttribute('data-e', 'callback value');
            }
          },
        );
      }
      const current = document.createElement(name);
      for (const key of ['a', 'b', 'c', 'd', 'e']) current.setAttribute('data-' + key, 'original');
      morph(
        current,
        '<morphin-attribute-reaction data-a="server" data-b="original" data-c="original" data-d="original" data-e="original"></morphin-attribute-reaction>',
      );
      check(current.getAttribute('data-a') === 'server', 'initial attribute was not updated');
      check(
        current.getAttribute('data-e') === 'original',
        'later attribute ignored an earlier reaction',
      );
    },
  },
  {
    name: 'equal single-control wrappers copy state and respect an opaque child',
    run({ document, morph }) {
      const markup =
        '<main><label>Name <input value="server"></label><label>Widget <input data-morphin="false" value="server"></label></main>';
      const current = root(document, markup);
      const next = root(document, markup);
      const [field, widget] = current.querySelectorAll('input');
      field.value = 'old draft';
      widget.value = 'widget draft';
      next.querySelector('input').value = 'incoming draft';
      morph(current, next);
      check(field.value === 'incoming draft', 'incoming live value was lost');
      check(widget.value === 'widget draft', 'the opaque control lost its value');
    },
  },

  ...[false, true].flatMap((contentOnly) =>
    [false, true].map((custom) => ({
      name: `skip preserves the entire boundary (${contentOnly ? 'content' : 'outer'}, ${custom ? 'predicate' : 'default'})`,
      run({ document, morph }) {
        const current = root(
          document,
          '<section class="client" data-morphin="false"><div data-morphin="true"><input id="kept" value="server"></div></section>',
        );
        const nested = current.firstChild;
        const field = nested.firstChild;
        field.value = 'typed';
        let nestedUpdates = 0;
        const children = '<div data-morphin="true"><input id="kept" value="new"></div><b>Added</b>';
        morph(
          current,
          contentOnly
            ? children
            : `<section class="server" data-morphin="false">${children}</section>`,
          {
            contentOnly,
            ...(custom ? { skip: (element) => element === current } : {}),
            beforeUpdate: (element) => {
              if (element !== current) nestedUpdates++;
            },
          },
        );
        check(
          current.className === 'client' && current.childNodes.length === 1,
          'skipped boundary changed',
        );
        check(
          current.firstChild === nested && nested.firstChild === field && field.value === 'typed',
          'skipped identity/state changed',
        );
        check(nestedUpdates === 0, 'hook descended into skipped content');
      },
    })),
  ),
  {
    name: 'marked descendants of skipped nodes never match an incoming public key',
    run({ document, morph }) {
      for (const publicFirst of [false, true]) {
        const current = root(
          document,
          '<main><section id="boundary" data-morphin="false"><i id="private" data-morphin="true">Client</i></section><aside id="public"></aside></main>',
        );
        const field = current.querySelector('i');
        const section =
          '<section id="boundary" data-morphin="false"><i id="private" data-morphin="true">Ignored</i></section>';
        const aside = '<aside id="public"><i id="private">Public</i></aside>';
        morph(current, `<main>${publicFirst ? aside + section : section + aside}</main>`);
        check(
          current.querySelector('section i') === field && field.textContent === 'Client',
          'private key borrowed',
        );
        check(
          current.querySelector('aside i') !== field &&
            current.querySelector('aside i').textContent === 'Public',
          'public output missing',
        );
      }
    },
  },
  {
    name: 'custom keys receive elements, including when siblings are text or comments',
    run({ document, morph }) {
      for (const [before, after] of [
        [
          '<main>Hello<!--old--><i data-key="a">A</i></main>',
          '<main>World<!--new--><i data-key="a">B</i></main>',
        ],
        [
          '<main>Old<i data-key="a">A</i><!--old--></main>',
          '<main><!--new--><i data-key="a">B</i>New</main>',
        ],
      ]) {
        const current = root(document, before);
        const keyed = current.querySelector('i');
        morph(current, after, {
          key(element) {
            check(element.nodeType === 1, 'key received a non-element');
            return element.getAttribute('data-key');
          },
        });
        check(current.querySelector('i') === keyed, 'custom-key identity lost');
        check(current.isEqualNode(root(document, after)), 'custom-key DOM mismatch');
      }
    },
  },
  {
    name: 'empty functional keys are unkeyed without duplicate warnings',
    run({ document, morph }) {
      const current = root(document, '<main><i>A</i><i>B</i></main>');
      const [a, b] = current.children;
      let warnings = 0;
      morph(current, '<main><i>A2</i><i>B2</i></main>', {
        key: () => '',
        onWarning: () => warnings++,
      });
      check(current.firstChild === a && current.lastChild === b, 'unkeyed identities lost');
      check(warnings === 0, 'empty keys reported as duplicates');
    },
  },
  {
    name: 'numeric-looking strings retain their exact identity',
    run({ document, morph }) {
      const current = root(document, '<main><i id="0"></i><i id="-1"></i><i id="3.14"></i></main>');
      const [a, b, c] = current.children;
      morph(current, '<main><i id="3.14"></i><i id="0"></i><i id="-1"></i></main>', {
        key: (element) => element.id,
      });
      check(current.firstChild === c && current.children[1] === a && current.lastChild === b, 'lost identity');
    },
  },
  {
    name: 'empty and non-string key results leave nodes unkeyed without coercion',
    run({ document, morph }) {
      for (const value of ['', null, undefined, 0, 42, -1, 3.14, Symbol(), false, true]) {
        const key = (el) => (el.hasAttribute('live') ? value : null);
        const current = root(document, '<main><i live>A</i><i>B</i></main>');
        const first = current.firstChild;
        morph(current, '<main><i>B</i><i live>A</i></main>', { key });
        check(current.firstChild === first && first.textContent === 'B', 'expected positional update');

        const skipped = root(document, '<main data-morphin="false"><i live>A</i></main>');
        morph(skipped, '<i live>B</i>', { key, contentOnly: true, islands: '[live]' });
        check(skipped.textContent === 'A', 'unkeyed island was updated');
      }
    },
  },
  ...['wire:key', 'data.key', 'data-1', '1key', '-1key', 'clé'].map((attribute) => ({
    name: `literal key attribute ${attribute} is safely queried`,
    run({ document, morph }) {
      const current = root(
        document,
        `<main><i ${attribute}="a">A</i><i ${attribute}="b">B</i></main>`,
      );
      const [a, b] = current.children;
      morph(current, `<main><i ${attribute}="b">B2</i><i ${attribute}="a">A2</i></main>`, {
        key: attribute,
      });
      check(current.firstChild === b && current.lastChild === a, 'literal attribute identity lost');
    },
  })),
  ...[false, true].map((contentOnly) => ({
    name: `template root preserves keyed reorders (${contentOnly ? 'content' : 'outer'})`,
    run({ document, morph }) {
      const current = root(
        document,
        '<template><i id="a">A</i><template><b id="b">B</b></template></template>',
      );
      const a = current.content.firstChild;
      const b = current.content.lastChild.content.firstChild;
      const next = '<b id="b">B2</b><template><i id="a">A2</i></template>';
      const result = morph(current, contentOnly ? next : `<template>${next}</template>`, {
        contentOnly,
      });
      check(result === current, 'template root replaced');
      check(current.content.firstChild === b, 'nested keyed b identity lost');
      check(current.content.lastChild.content.firstChild === a, 'nested keyed a identity lost');
    },
  })),
  ...['node', 'fragment', 'nodes'].flatMap((kind) =>
    [1, -1, 'multiple'].map((selection) => ({
      name: `new select copies live ${selection} selection from caller ${kind}`,
      run({ document, morph }) {
        const current = root(document, '<main></main>');
        const incoming = root(
          document,
          `<main><section><select${selection === 'multiple' ? ' multiple' : ''}><option selected>A</option><option>B</option></select></section></main>`,
        );
        const select = incoming.querySelector('select');
        if (selection === 'multiple') {
          select.options[0].selected = false;
          select.options[1].selected = true;
        } else select.selectedIndex = selection;
        const fragment = document.createDocumentFragment();
        fragment.append(incoming);
        const input =
          kind === 'node' ? incoming : kind === 'fragment' ? fragment : fragment.childNodes;
        morph(current, input);
        const copied = current.querySelector('select');
        check(copied !== select && incoming.parentNode === fragment, 'caller ownership changed');
        check(
          copied.selectedIndex === (selection === 'multiple' ? 1 : selection),
          'live selection lost',
        );
        check(select.selectedIndex === copied.selectedIndex, 'incoming state changed');
        check(
          copied.options[0].selected === select.options[0].selected &&
            copied.options[1].selected === select.options[1].selected,
          'option selectedness lost',
        );
      },
    })),
  ),
  {
    name: 'new template subtree copies its live select state',
    run({ document, morph }) {
      const current = root(document, '<main></main>');
      const incoming = root(
        document,
        '<main><template><select><option>A</option><option>B</option></select></template></main>',
      );
      const select = incoming.firstChild.content.firstChild;
      select.selectedIndex = 1;
      morph(current, incoming);
      check(current.firstChild.content.firstChild.selectedIndex === 1, 'template selection lost');
      check(
        incoming.firstChild.content.firstChild === select && select.selectedIndex === 1,
        'incoming template changed',
      );
    },
  },
  {
    name: 'SVG elements named template or select remain ordinary namespaced elements',
    run({ document, morph }) {
      const current = root(document, '<main></main>');
      const incoming = root(document, '<main><svg></svg></main>');
      incoming.firstChild.append(
        document.createElementNS(svg, 'template'),
        document.createElementNS(svg, 'select'),
      );
      morph(current, incoming);
      check(current.isEqualNode(incoming), 'non-HTML clone mistaken for a control');
    },
  },
  ...['xlink:href', 'href'].flatMap((name) =>
    [false, true].map((reverse) => ({
      name: `equal ${name} value retains incoming attribute namespace (${reverse ? 'remove' : 'add'} namespace)`,
      run({ document, morph }) {
        const current = document.createElementNS(svg, 'use');
        const incoming = current.cloneNode(false);
        const namespace = name.includes(':') ? xlink : 'urn:attribute';
        (reverse ? incoming : current).setAttribute(name, '#shape');
        (reverse ? current : incoming).setAttributeNS(namespace, name, '#shape');
        const result = morph(current, incoming);
        check(result === current, 'SVG root identity changed');
        check(current.isEqualNode(incoming), 'namespace differs despite equal strings');
      },
    })),
  ),
  ...['same', 'replacement', 'invalid'].map((kind) => ({
    name: `outer fragment whitespace preserves caller input (${kind})`,
    run({ document, morph }) {
      const current = root(document, '<main>Old</main>');
      const fragment = document.createDocumentFragment();
      fragment.append(
        document.createTextNode('\n'),
        root(document, kind === 'replacement' ? '<aside>New</aside>' : '<main>New</main>'),
        document.createTextNode('\n'),
      );
      if (kind === 'invalid') fragment.append(root(document, '<b>Extra</b>'));
      const nodes = [...fragment.childNodes];
      let result;
      let error;
      try {
        result = morph(current, fragment);
      } catch (caught) {
        error = caught;
      }
      check(
        fragment.childNodes.length === nodes.length &&
          nodes.every((node, i) => fragment.childNodes[i] === node),
        'caller fragment changed',
      );
      if (kind === 'invalid') {
        check(error?.name === 'TypeError', 'invalid root count accepted');
        check(current.textContent === 'Old', 'current mutated before validation');
      } else {
        if (error) throw error;
        check(result.textContent === 'New', 'trimmed fragment output mismatch');
        check(
          result.localName === (kind === 'replacement' ? 'aside' : 'main'),
          'wrong output root',
        );
      }
    },
  })),
  {
    name: 'surrounding whitespace permits consumed and parsed root replacement',
    run({ document, morph }) {
      for (const consumeInput of [false, true]) {
        const current = root(document, '<main>Old</main>');
        const fragment = document.createDocumentFragment();
        const incoming = root(document, '<aside>New</aside>');
        fragment.append(document.createTextNode(' '), incoming, document.createTextNode(' '));
        const result = morph(current, fragment, { consumeInput });
        check(result === incoming || !consumeInput, 'consumed root cloned');
        check(result !== incoming || consumeInput, 'caller root transferred without consent');
        check(
          result.localName === 'aside' && result.textContent === 'New',
          'consumed output mismatch',
        );
      }
      const result = morph(root(document, '<main>Old</main>'), '\n <aside>New</aside> \n');
      check(result.localName === 'aside', 'parsed whitespace created extra roots');
    },
  },
  ...['skipContent', 'replaceContent'].map((option) => ({
    name: `${option} predicates receive elements, not the fragment root`,
    run({ document, morph }) {
      const current = document.createDocumentFragment();
      current.append(root(document, '<i>Old</i>'));
      let calls = 0;
      morph(current, '<i>New</i>', {
        contentOnly: true,
        [option]: (element) => {
          check(element.nodeType === 1, 'rule received a non-element');
          calls++;
          return element.matches('[data-skip]');
        },
      });
      check(current.textContent === 'New' && calls > 0, 'element rule not evaluated');
    },
  })),
  ...['input', 'textarea', 'option'].map((tag) => ({
    name: `contentOnly does not copy fragment state onto a ${tag} root`,
    run({ document, morph }) {
      const current = document.createElement(tag);
      if (tag === 'input') {
        current.value = 'client';
        current.checked = true;
      } else if (tag === 'textarea') {
        current.textContent = 'Old';
        current.value = 'client';
      } else current.selected = true;
      const result = morph(current, tag === 'input' ? '' : 'New', { contentOnly: true });
      check(result === current, 'content root replaced');
      if (tag === 'option') check(current.selected, 'root selectedness copied from fragment');
      else check(current.value === 'client', 'root live value overwritten');
      if (tag === 'input') check(current.checked, 'root checkedness overwritten');
      else check(current.textContent === 'New', 'content not updated');
    },
  })),
  {
    name: 'contentOnly textarea retains native defaultValue and pristine value behavior',
    run({ document, morph }) {
      const current = document.createElement('textarea');
      current.textContent = 'Old';
      morph(current, 'New', { contentOnly: true });
      check(
        current.defaultValue === 'New' && current.value === 'New',
        'pristine textarea does not follow content',
      );
      check(current.namespaceURI === html, 'test expected an HTML control');
    },
  },
  {
    name: 'preprocess incoming keys before morph to establish new identity matches',
    run({ document, morph }) {
      const current = root(document, '<main><i id="a">A</i><i id="b">B</i></main>');
      const incoming = root(document, '<main><i id="a">New</i></main>');
      const b = current.lastChild;
      incoming.firstChild.id = 'b';
      morph(current, incoming, {
        beforeUpdate(_, next) {
          next.setAttribute('data-prepared', 'yes');
        },
      });
      check(
        current.firstChild === b && current.childNodes.length === 1,
        'preprocessed key not matched',
      );
      check(
        b.textContent === 'New' && b.getAttribute('data-prepared') === 'yes',
        'hook attribute edit lost',
      );
    },
  },
];
