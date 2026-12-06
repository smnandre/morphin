import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { resolve } from 'node:path';

// Globals of the bundles injected into the page.
declare const Morphin: typeof import('../src/morphin.ts');
declare const Scenarios: typeof import('../test/scenarios.ts');
declare const Fuzz: typeof import('../test/fuzz.ts');

const entries = [['Morphin', 'dist/morphin.js']];
const scripts = [];
for (const [globalName, entry] of entries) {
  const output = await build({
    entryPoints: [resolve(entry)],
    bundle: true,
    format: 'iife',
    globalName,
    platform: 'browser',
    write: false,
  });
  scripts.push(output.outputFiles[0].text);
}
// The differential fuzzer (test/fuzz.ts) also runs natively: jsdom has no moveBefore() and its own
// parser and form controls.
const fuzzer = (
  await build({
    entryPoints: [resolve('test/fuzz.ts')],
    bundle: true,
    format: 'iife',
    globalName: 'Fuzz',
    platform: 'browser',
    write: false,
  })
).outputFiles[0].text;
const scenarios = (
  await build({
    entryPoints: [resolve('test/scenarios.ts')],
    bundle: true,
    format: 'iife',
    globalName: 'Scenarios',
    platform: 'browser',
    write: false,
  })
).outputFiles[0].text;
const fuzzSeeds = Number(process.env.MORPHIN_FUZZ_RUNS || 300);
const available = { chromium, firefox, webkit };
const names = process.env.MORPHIN_BROWSERS?.split(',') ?? Object.keys(available);
for (const name of names) {
  const type = available[name];
  if (!type) throw Error('Unknown browser engine: ' + name);
  await check(type);
}

async function check(type) {
  const browser = await type.launch({
    headless: true,
    timeout: 10000,
    ...(type === chromium && process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
  });
  let deadline;
  try {
    const page = await browser.newPage();
    if (process.env.MORPHIN_DISABLE_MOVE_BEFORE === '1') {
      await page.evaluate(() => {
        for (const prototype of [
          Element.prototype,
          Document.prototype,
          DocumentFragment.prototype,
        ]) {
          delete (prototype as { moveBefore?: unknown }).moveBefore;
        }
      });
    }
    const held = [];
    await page.route('https://morphin.invalid/**', (route) => {
      if (new URL(route.request().url()).pathname === '/hold.js') held.push(route);
      else if (route.request().url().endsWith('/error.js')) return route.abort();
      else
        return route.fulfill({
          contentType: 'text/javascript',
          body: 'window.resourceLoaded=true;',
        });
    });
    await page.setContent('<!doctype html><html><head></head><body></body></html>');
    await page.addScriptTag({ content: scripts.join('\n') });
    const run = page.evaluate(async () => {
      const q = (node, selector) => Element.prototype.querySelector.call(node, selector);
      const children = (node) =>
        Object.getOwnPropertyDescriptor(Node.prototype, 'childNodes').get.call(node);
      const attr = (node, name) => Element.prototype.getAttribute.call(node, name);
      const check = (value, message) => {
        if (!value) throw Error(message);
      };
      let checks = 0;
      const names = [
        'querySelector',
        'querySelectorAll',
        'matches',
        'attributes',
        'children',
        'childNodes',
        'firstChild',
        'firstElementChild',
        'lastChild',
        'nextSibling',
        'previousSibling',
        'parentNode',
        'parentElement',
        'ownerDocument',
        'nodeType',
        'localName',
        'namespaceURI',
        'getAttribute',
        'getAttributeNS',
        'getAttributeNodeNS',
        'hasAttribute',
        'hasAttributeNS',
        'setAttribute',
        'setAttributeNS',
        'setAttributeNodeNS',
        'removeAttribute',
        'removeAttributeNS',
        'insertBefore',
        'append',
        'remove',
        'cloneNode',
        'isEqualNode',
        'getRootNode',
        'contains',
        'innerHTML',
        'outerHTML',
        'id',
        'constructor',
        '__proto__',
      ];
      for (const alias of ['name', 'id'])
        for (const name of names)
          for (const mode of ['outer', 'inner', 'hooks']) {
            const host = document.createElement('div');
            host.innerHTML =
              '<form id="owner"><input ' +
              alias +
              '="' +
              name +
              '"><input id="stable" value="before"></form>';
            document.body.append(host);
            const form = host.firstChild,
              field = q(form, '#stable');
            const template = document.createElement('template');
            template.innerHTML =
              '<form id="owner" class="updated"><input ' +
              alias +
              '="' +
              name +
              '"><input id="stable" value="after"></form>';
            const incoming = template.content.firstChild;
            if (mode === 'outer') Morphin.morph(form, incoming);
            else if (mode === 'inner')
              Morphin.morph(form, children(incoming), { contentOnly: true });
            else
              Morphin.morph(form, children(incoming), {
                contentOnly: true,
                keepValue: (node) => node === document.activeElement,
                beforeUpdate() {},
              });
            check(
              q(form, '#stable') === field && field.value === 'after',
              alias + '=' + name + ' ' + mode,
            );
            if (mode === 'outer')
              check(attr(form, 'class') === 'updated', 'form attributes ' + name);
            host.remove();
            checks++;
          }
      for (const name of [
        'matches',
        'querySelector',
        'attributes',
        'ownerDocument',
        'parentNode',
      ]) {
        const host = document.createElement('div');
        host.innerHTML =
          '<form id="associated"><input id="stable" value="before"></form><input form="associated" name="' +
          name +
          '"><input form="associated" name="' +
          name +
          '">';
        document.body.append(host);
        const form = host.firstChild,
          field = q(form, '#stable');
        Morphin.morph(form, '<input id="stable" value="after">', { contentOnly: true });
        check(q(form, '#stable') === field && field.value === 'after', 'associated ' + name);
        host.remove();
        checks++;
      }
      const root = document.createElement('main');
      document.body.append(root);
      const regions = {
        skip: (owner) => ({ skip: (node) => node === owner }),
        skipContent: (owner) => ({ skipContent: (node) => node === owner }),
        'skipContent with veto': (owner) => ({
          skipContent: (node) => node === owner,
          beforeUpdate: (node) => node !== owner,
        }),
      };
      for (const [region, options] of Object.entries(regions))
        for (const first of [false, true]) {
          const source = '<section id="source"><input id="field" value="client"></section>',
            dest = '<aside id="dest"></aside>';
          root.innerHTML = first ? dest + source : source + dest;
          const owner = root.querySelector('section'),
            field = root.querySelector('input');
          const nextSource = '<section id="source"></section>',
            nextDest = '<aside id="dest"><input id="field" value="server"></aside>';
          // skip and skipContent leave the region's content as it is and keep its keyed nodes out of matching.
          Morphin.morph(root, first ? nextDest + nextSource : nextSource + nextDest, {
            contentOnly: true,
            ...options(owner),
          });
          check(
            owner.querySelector('input') === field && field.value === 'client',
            'region ' + region + ' ' + first,
          );
          checks++;
        }
      for (const keyed of [false, true]) {
        const row = (name) =>
          '<li' + (keyed ? ' id="' + name + '"' : '') + '><input value="' + name + '"></li>';
        root.innerHTML = '<ul>' + row('Alice') + row('Bob') + '</ul>';
        const list = root.firstChild as HTMLUListElement;
        const alice = list.firstChild as HTMLLIElement;
        const bob = list.lastChild;
        const aliceField = alice.firstChild as HTMLInputElement;
        aliceField.dataset.local = 'kept';
        let clicks = 0;
        alice.addEventListener('click', () => clicks++);
        Morphin.morph(list, row('Chloe') + row('Alice') + row('Bob'), {
          contentOnly: true,
        });
        const position = keyed ? 1 : 0;
        check(list.children[position] === alice, 'insert identity ' + keyed);
        check(list.children[position + 1] === bob, 'second row identity ' + keyed);
        check(
          alice.firstChild === aliceField && aliceField.value === (keyed ? 'Alice' : 'Chloe'),
          'insert live field ' + keyed,
        );
        alice.click();
        check(clicks === 1, 'insert direct listener ' + keyed);
        checks++;
      }
      let boundaryName;
      customElements.define(
        'morphin-boundary-test',
        class extends HTMLElement {
          static observedAttributes = ['data-update'];
          attributeChangedCallback(name, old, value) {
            if (value === 'new') this.nextElementSibling.setAttribute(boundaryName, 'false');
          }
        },
      );
      for (boundaryName of ['data-morphin']) {
        root.innerHTML =
          '<morphin-boundary-test data-update="old"></morphin-boundary-test><section><p>Keep</p><b data-morphin="true">Old</b></section>';
        Morphin.morph(
          root,
          '<morphin-boundary-test data-update="new"></morphin-boundary-test><section><p>Changed</p><b data-morphin="true">New</b></section>',
          { contentOnly: true },
        );
        const section = root.querySelector('section');
        check(
          section.hasAttribute(boundaryName) &&
            section.querySelector('p').textContent === 'Keep' &&
            section.querySelector('b').textContent === 'Old',
          'custom element boundary ' + boundaryName,
        );
        checks++;
      }
      root.innerHTML = '<section><input id="focused" value="typed"></section><aside></aside>';
      const movingFocus = root.querySelector('input');
      movingFocus.focus();
      movingFocus.setSelectionRange(2, 2);
      Morphin.morph(
        root,
        '<section></section><aside><div id="new-wrapper"><input id="focused" value="typed"></div></aside>',
        { contentOnly: true },
      );
      check(
        root.querySelector('#new-wrapper input') === movingFocus,
        'focused field identity across new wrapper',
      );
      checks++;
      check(
        document.activeElement === movingFocus && movingFocus.selectionStart === 2,
        'focused field and selection restored across new wrapper',
      );
      checks++;
      root.remove();
      return { checks };
    });
    const result = await Promise.race([
      run,
      new Promise((_, reject) => {
        deadline = setTimeout(
          () => reject(Error('Browser regressions exceeded 10 seconds')),
          10000,
        );
      }),
    ]);
    assert.ok(result.checks > 200);
    await page.addScriptTag({ content: scenarios + '\n' + fuzzer });
    result.scenarios = await page.evaluate(() => {
      for (const { name, run } of Scenarios.scenarios) {
        try {
          run({ document, morph: Morphin.morph });
        } catch (error) {
          throw Error(name + ': ' + error.message);
        }
      }
      return Scenarios.scenarios.length;
    });
    result.fuzzed = await page.evaluate(
      (seeds) => Fuzz.fuzz({ document, morph: Morphin.morph }, 1, seeds),
      fuzzSeeds,
    );
    console.log(
      JSON.stringify({
        engine: type.name(),
        browser: browser.version(),
        fallback: process.env.MORPHIN_DISABLE_MOVE_BEFORE === '1',
        ...result,
      }),
    );
    for (const route of held) await route.abort().catch(() => {});
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}
