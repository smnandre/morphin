import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.ts';

describe('integration recipes', () => {
  // Integration patterns documented in the README.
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
