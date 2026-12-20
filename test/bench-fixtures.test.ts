import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { it } from 'node:test';
import { JSDOM } from 'jsdom';
import { fixtures, historicFixtures } from '../bench/bench-cases.ts';
import { matrixFixtures } from '../bench/bench-matrix.ts';

const { document } = new JSDOM('').window;

function parse(markup: string): Element {
  const template = document.createElement('template');
  template.innerHTML = markup;
  return template.content.firstElementChild!;
}

function byName(name: string) {
  const fixture = fixtures.find((fixture) => fixture.name === name);
  assert(fixture, name);
  return { before: parse(fixture.before), after: parse(fixture.after) };
}

function checkSize(node: Element, depth = 0, width = 50): number {
  assert(depth <= 7);
  assert(node.children.length <= width);
  return Math.max(
    depth,
    ...Array.from(node.children, (child) => checkSize(child, depth + 1, width)),
  );
}

it('keeps the benchmark DOM within the documented width and depth', () => {
  for (const fixture of fixtures) {
    for (const html of [fixture.before, fixture.after, fixture.next]) {
      if (html === undefined) continue;
      const root = parse(html);
      const depth = checkSize(root, 0, Number(fixture.dimensions?.frameRows ?? 50));
      if (fixture.dimensions?.treeDepth !== undefined) {
        assert([0, 1, 3, 7].includes(depth), fixture.name);
        assert.equal(depth, fixture.dimensions.treeDepth, fixture.name);
      }
      const matchDepth = fixture.dimensions?.matchDepth;
      if (typeof matchDepth === 'number') {
        assert([0, 1, 3, 7].includes(matchDepth), fixture.name);
        let matched = matchDepth === 0 ? root : root.querySelector('[id]');
        let actualDepth = 0;
        while (matched && matched !== root) {
          matched = matched.parentElement;
          actualDepth++;
        }
        assert.equal(matched, root, fixture.name);
        assert.equal(actualDepth, matchDepth, fixture.name);
      }
    }
  }
});

it('changes only the selected option in a complete form', () => {
  const { before, after } = byName('form/full/selected-option-only');
  const original = before.querySelector('select')!;
  const updated = after.querySelector('select')!;
  assert.equal(original.value, 'standard');
  assert.equal(updated.value, 'pickup');
  for (const option of original.options)
    option.toggleAttribute('selected', option.value === updated.value);
  assert(before.isEqualNode(after));
});

it('changes only the textarea text in a complete form', () => {
  const { before, after } = byName('form/full/textarea-content-only');
  const original = before.querySelector('textarea')!;
  const updated = after.querySelector('textarea')!;
  assert.notEqual(original.value, updated.value);
  original.textContent = updated.value;
  assert(before.isEqualNode(after));
});

it('disables a subset of controls in a complete form', () => {
  const { before, after } = byName('form/full/disable-some');
  assert.equal(before.querySelectorAll(':disabled').length, 0);
  const disabled = Array.from(after.querySelectorAll(':disabled'), (node) =>
    node.getAttribute('name'),
  );
  assert.deepEqual(disabled, ['email', 'delivery', 'notes', 'submit']);
  assert(after.querySelectorAll(':enabled').length > 0);
  for (const name of disabled)
    before.querySelector(`[name="${name}"]`)!.setAttribute('disabled', '');
  assert(before.isEqualNode(after));
});

it('changes only the row order in the table reorder scenarios', () => {
  for (const fixture of fixtures.filter((fixture) => fixture.name.startsWith('reorder/'))) {
    const { before, after } = byName(fixture.name);
    const tbody = before.querySelector('tbody')!;
    const rows = new Map(Array.from(tbody.rows, (row) => [row.id, row]));
    const order = Array.from(after.querySelector('tbody')!.rows, (row) => row.id);
    assert.equal(rows.size, order.length);
    assert.notDeepEqual([...rows.keys()], order, fixture.name);
    tbody.append(...order.map((key) => rows.get(key)!));
    assert(before.isEqualNode(after), fixture.name);
  }
});

it('narrows, replaces and clears autocomplete results', () => {
  for (const name of ['narrow-results', 'replace-results', 'refine-to-empty']) {
    const { before, after } = byName(`historic/autocomplete/${name}`);
    const original = Array.from(before.querySelectorAll('[role="option"]'), (option) => option.id);
    const results = [...after.querySelectorAll('[role="option"]')];
    assert.equal(original.length, 24);
    assert.equal(results.length, 8);
    assert.equal(
      results.filter((option) => original.includes(option.id)).length,
      name === 'replace-results' ? 0 : 8,
    );
    const selected = results.filter((option) => option.getAttribute('aria-selected') === 'true');
    assert.equal(selected.length, 1);
    assert.equal(
      after.querySelector('[role="combobox"]')!.getAttribute('aria-activedescendant'),
      selected[0].id,
    );
  }
  const sequence = historicFixtures.find((fixture) => fixture.name.endsWith('/refine-to-empty'))!;
  const cleared = parse(sequence.next!);
  assert.equal(cleared.querySelectorAll('[role="option"]').length, 0);
  assert(cleared.querySelector('[role="listbox"]')!.hasAttribute('hidden'));
  assert.equal(cleared.querySelector('[role="combobox"]')!.getAttribute('aria-expanded'), 'false');
});

it('changes one selection and preserves all other choice markup', () => {
  for (const fixture of historicFixtures.filter((fixture) =>
    fixture.name.startsWith('historic/choice/'),
  )) {
    const { before, after } = byName(fixture.name);
    const radio = fixture.name.includes('/radio-');
    const selector = radio ? 'input[type="radio"]' : 'option';
    const attribute = radio ? 'checked' : 'selected';
    const original = [...before.querySelectorAll(selector)];
    const updated = [...after.querySelectorAll(selector)];
    assert.equal(original.length, fixture.dimensions!.choices);
    assert.equal(updated.length, original.length);
    assert.equal(
      original.findIndex((choice) => choice.hasAttribute(attribute)),
      1,
    );
    const current = updated.filter((choice) => choice.hasAttribute(attribute));
    assert.equal(current.length, 1);
    assert.equal(updated.indexOf(current[0]), original.length - 2);
    original.forEach((choice, index) =>
      choice.toggleAttribute(attribute, updated[index].hasAttribute(attribute)),
    );
    assert(before.isEqualNode(after), fixture.name);
  }
});

it('adds, updates and clears field errors with matching descriptions', () => {
  const added = byName('historic/validation/show-errors');
  const revised = byName('historic/validation/update-errors');
  const invalidFields = (root: Element) => [...root.querySelectorAll('input[aria-invalid="true"]')];
  assert.equal(invalidFields(added.before).length, 0);
  assert(added.after.isEqualNode(revised.before));
  assert.deepEqual(
    invalidFields(added.after).map((field) => field.getAttribute('name')),
    ['name', 'email', 'postcode'],
  );
  assert.deepEqual(
    invalidFields(revised.after).map((field) => field.getAttribute('name')),
    ['email', 'street', 'postcode'],
  );
  for (const root of [added.after, revised.after]) {
    for (const field of invalidFields(root)) {
      const description = field.getAttribute('aria-describedby');
      assert.equal(description, field.id.replace('INSTANCE-', 'INSTANCE-error-'));
      assert(root.querySelector(`#${description}`)?.textContent);
    }
  }
  assert(!revised.after.querySelector('[name="name"]')!.hasAttribute('aria-describedby'));
});

it('crosses input modes for every matrix situation and varies match depth without changing width', () => {
  const matrix = matrixFixtures();
  const byName = new Map(matrix.map((fixture) => [fixture.name, fixture]));
  assert.equal(byName.size, matrix.length);
  assert(matrix.length >= 1000);
  for (const fixture of matrix.filter((fixture) => fixture.input === 'html')) {
    const partner = byName.get(fixture.name.replace(/\/html$/, '/dom'));
    assert(partner);
    assert.equal(partner.before, fixture.before);
    assert.equal(partner.after, fixture.after);
  }
  assert.equal(matrix.filter((fixture) => fixture.input === 'html').length * 2, matrix.length);

  const fixture = byName.get('matrix/edit-few/d7/w10/few/spread/id/several/html')!;
  const root = parse(fixture.before);
  assert.equal(root.children.length, 10);
  assert.equal(checkSize(root), 7);
  assert.equal(fixture.retain?.length, 2);
  const depths = new Set(
    fixture.retain!.map((key) => {
      let node = root.querySelector('#bench-INSTANCE-' + key)!;
      let depth = 0;
      while (node !== root) {
        node = node.parentElement!;
        depth++;
      }
      return depth;
    }),
  );
  assert.equal(depths.size, 2);
});

it('lists only historical and demo variants for --realistic', () => {
  const list = (args: string[]) =>
    execFileSync(process.execPath, ['bench/bench.ts', '--list', '--realistic', ...args], {
      encoding: 'utf8',
    }).trimEnd().split('\n');
  const cases = list([]);
  assert.equal(cases.length, 40);
  assert.equal(cases.filter((line) => line.includes('catalog/historic/')).length, 24);
  assert.deepEqual(list(['--case=catalog/demo']), cases.filter((line) => line.includes('catalog/demo/')));
});
