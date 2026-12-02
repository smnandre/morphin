import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { morph } from '../src/morphin.mjs';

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
afterEach(() => { for (const window of windows.splice(0)) window.close(); });

it('detects duplicate custom identities in template contents before cross-parent reuse', () => {
  const document = setup('<main><section><b data-key="same">Old</b></section><aside></aside></main>');
  const root = document.querySelector('main');
  const original = root.querySelector('b');
  const updated = [], warnings = [];
  morph(root, '<aside><b data-key="same">Public</b></aside><template><b data-key="same">Inert</b></template>', {
    contentOnly: true,
    key: node => node.getAttribute?.('data-key'),
    beforeUpdate: node => { updated.push(node); },
    onWarning: warning => warnings.push(warning),
  });
  assert.deepEqual(warnings.map(warning => [warning.code, warning.details.keys]), [['duplicate-key', ['same']]]);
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
  const document = setup('<select multiple><optgroup id="left"><option id="a" selected>A</option></optgroup><optgroup id="right" disabled><option id="b">B</option></optgroup></select>');
  const select = document.querySelector('select');
  const a = select.querySelector('#a');
  const b = select.querySelector('#b');
  const incoming = select.cloneNode(false);
  incoming.innerHTML = '<optgroup id="left"><option id="b" selected>B2</option></optgroup><optgroup id="right" disabled><option id="a">A2</option></optgroup>';
  incoming.querySelector('#b').selected = false;
  incoming.querySelector('#a').selected = true;
  morph(select, incoming);
  assert.deepEqual([...select.options], [b, a]);
  assert.deepEqual([...select.options].map(option => option.selected), [false, true]);
  assert.deepEqual([...select.options].map(option => option.defaultSelected), [true, false]);
  assert.equal(a.parentNode.disabled, true);
  assert.equal(incoming.querySelector('#a').selected, true);
});

it('chooses the first enabled single-select option through disabled groups and reordered keys', () => {
  const document = setup('<select><option id="enabled">Old</option><optgroup id="group"><option id="disabled">Old disabled</option></optgroup></select>');
  const select = document.querySelector('select');
  const enabled = select.querySelector('#enabled');
  const disabled = select.querySelector('#disabled');
  morph(select, '<optgroup id="group" disabled><option id="disabled">Disabled</option></optgroup><option disabled>Also disabled</option><option id="enabled">Enabled</option>', { contentOnly: true });
  assert.equal(select.options[0], disabled);
  assert.equal(select.options[2], enabled);
  assert.equal(select.selectedIndex, 2);
  assert.equal(select.value, 'Enabled');
});

it('bounds rejected and accepted root replacements between adjacent text and comment siblings', () => {
  const document = setup('<body>prefix<main>Old</main><!--after--><aside>Neighbor</aside></body>');
  const root = document.querySelector('main');
  const siblings = [...document.body.childNodes];
  assert.throws(() => morph(root, fragment(document, '<i>One</i><b>Two</b>')), /one root/);
  assert.deepEqual([...document.body.childNodes], siblings);
  assert.equal(root.outerHTML, '<main>Old</main>');
  const result = morph(root, '<section>Incoming</section>');
  assert.equal(result.outerHTML, '<section>Incoming</section>');
  assert.deepEqual([...document.body.childNodes], [siblings[0], result, siblings[2], siblings[3]]);
  assert.equal(root.parentNode, null);
});

it('moves namespaced identities out of templates while replacing incompatible namespaces', () => {
  const document = setup('<main><template><svg><a id="moving" href="old"></a></svg></template><a id="different">HTML</a><svg id="destination"></svg></main>');
  const root = document.querySelector('main');
  const template = root.querySelector('template');
  const moving = template.content.querySelector('a');
  const htmlLink = root.querySelector('#different');
  morph(root, '<template><svg></svg></template><svg id="destination"><a id="moving" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#new"></a><a id="different">SVG</a></svg>', { contentOnly: true });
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

it('discovers incoming islands through arrays and live node lists', () => {
  for (const array of [false, true]) {
    const document=setup('<main data-morphin="false"><b id="island" data-morphin="true">Old</b><i>Client</i></main>');
    const root=document.querySelector('main'),island=root.firstChild;
    const target=fragment(document,'<b id="island" data-morphin="true">New</b><i>Server</i>');
    morph(root,array?[...target.childNodes]:target.childNodes,{contentOnly:true});
    assert.equal(root.firstChild,island);
    assert.equal(island.textContent,'New');
    assert.equal(root.lastChild.textContent,'Client');
  }
});

it('captures select state when children arrive as an iterable', () => {
  const document=setup('<select><option>Old</option></select>'),select=document.querySelector('select');
  const target=fragment(document,'<option>A</option><option selected>B</option>');
  morph(select,[...target.childNodes],{contentOnly:true});
  assert.equal(select.selectedIndex,1);
  assert.equal(select.value,'B');
});

it('replaceContent overrides keepMissing', () => {
  const document=setup('<main><p>Old</p></main>'),root=document.querySelector('main'),old=root.firstChild;
  morph(root,'<p>New</p>',{contentOnly:true,replaceContent:node=>node===root,keepMissing:()=>true});
  assert.equal(root.childNodes.length,1);
  assert.notEqual(root.firstChild,old);
  assert.equal(old.parentNode,null);
  assert.equal(root.textContent,'New');
});

it('never reuses a source identity when incoming occurrences are ambiguous', () => {
  const document=setup('<main><b id="duplicate">Same</b></main>'),root=document.querySelector('main'),old=root.firstChild;
  morph(root,'<b id="duplicate">Same</b><b id="duplicate">Same</b>',{contentOnly:true});
  assert.equal(root.childNodes.length,2);
  assert.ok([...root.children].every(node=>node!==old));
  assert.equal(old.parentNode,null);
});

it('reuses keyed descendants when the root is replaced', () => {
  const document = setup('<main><section><input id="moving" value="old"></section></main><footer>Neighbor</footer>');
  const root = document.querySelector('main');
  const field = root.querySelector('input');
  const neighbor = document.querySelector('footer');
  const result = morph(root, '<aside><div><input id="moving" value="new"></div></aside>');
  assert.equal(result.localName, 'aside');
  assert.equal(result.querySelector('input'), field);
  assert.equal(field.value, 'new');
  assert.equal(result.nextSibling, neighbor);
});

it('rescues an existing identity into template contents inside a new wrapper', () => {
  const document = setup('<main><b id="moving">Old</b></main>');
  const root = document.querySelector('main');
  const moving = root.firstChild;
  morph(root, '<article><template><b id="moving">New</b></template></article>', { contentOnly: true });
  assert.equal(root.querySelector('template').content.firstChild, moving);
  assert.equal(moving.textContent, 'New');
});
