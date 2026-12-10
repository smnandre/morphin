import { demoFixtures } from './bench-demos.ts';

export interface Fixture {
  name: string;
  before: string;
  after: string;
  next?: string;
  elements: number;
  quick: boolean;
  input?: 'html' | 'dom';
  retain?: string[];
  retainDescendants?: boolean;
  positionalMatches?: string;
  identity?: 'unchanged' | 'replaced';
  form?: boolean;
  activeValue?: string;
  controls?: boolean;
  key?: 'data-key';
  dimensions?: Record<string, string | number>;
}

const root = (html: string, state?: string) =>
  `<main class="bench-root"${state ? ` data-state="${state}"` : ''}>${html}</main>`;
const list = (items: string[]) => `<ul>${items.join('')}</ul>`;
const chain = (tag: string, depth: number, leaf: string) =>
  `<${tag}>`.repeat(depth - 1) + leaf + `</${tag}>`.repeat(depth - 1);
const id = (key: string) => `bench-INSTANCE-${key}`;
const keyed = (key: string, text = key) => `<li id="${id(key)}">${text}</li>`;
const range = (size: number) => Array.from({ length: size }, (_, i) => String(i));

function fixture(
  name: string,
  before: string,
  after: string,
  options: Omit<Fixture, 'name' | 'before' | 'after' | 'elements'> & { rootState?: string },
): Fixture {
  const { next, rootState, ...metadata } = options;
  return {
    name,
    before: root(before),
    after: root(after, rootState),
    ...(next === undefined ? {} : { next: root(next) }),
    elements:
      1 +
      Math.max(...[before, after, next ?? ''].map((html) => (html.match(/<[a-z]/g) ?? []).length)),
    ...metadata,
  };
}

function oneMatch(size: number, position: 'first' | 'last'): Fixture {
  const rows = (state: string) =>
    list(
      range(size).map((_, i) => {
        const match = position === 'first' ? i === 0 : i === size - 1;
        return match ? keyed('match', state) : `<li>${state} ${i}</li>`;
      }),
    );
  return fixture(`one-match/${position}-${size}`, rows('before'), rows('after'), {
    quick: false,
    retain: ['match'],
    dimensions: { siblings: size, position, sharedIds: 1 },
  });
}

const positions = ['first', 'middle', 'last'] as const;
type Position = (typeof positions)[number];
const positionIndex = (size: number, position: Position) =>
  ({ first: 0, middle: Math.floor(size / 2), last: size - 1 })[position];
const shapeNames = ['leaf', 'children'] as const;
type Shape = (typeof shapeNames)[number];
const content = (text: string, shape: Shape) =>
  shape === 'leaf' ? text : `<span>${text}</span><em>Unchanged</em>`;
const branch = (levels: string[]) =>
  levels.reduceRight((inner, leaf) => (inner ? `${leaf}<section>${inner}</section>` : leaf), '');

const proportions = { none: 0, few: 0.1, many: 0.5, all: 1 };
type Density = keyof typeof proportions | 'one';

function levelsChanged(size: number, kind: Density): Set<string> {
  const count = kind === 'one' ? 1 : Math.round(size * proportions[kind]);
  return new Set(range(count).map((_, i) => String(Math.floor(((i + 0.5) * size) / count))));
}

function changeDensity(shape: 'wide' | 'deep', size: number, kind: Density): Fixture {
  const keys = range(size);
  const changes = levelsChanged(keys.length, kind);
  const markup = (edit: boolean) => {
    const tag = shape === 'wide' ? 'li' : 'span';
    const nodes = keys.map(
      (key) =>
        `<${tag} id="${id(key)}">${edit && changes.has(key) ? 'Updated' : 'Original'} ${key}</${tag}>`,
    );
    return shape === 'wide' ? list(nodes) : branch(nodes);
  };
  return fixture(`changes/${shape}-${size}/${kind}`, markup(false), markup(true), {
    quick: shape === 'wide' ? size === 50 : size === 3,
    retain: keys,
    identity: 'unchanged',
    dimensions: {
      shape,
      [shape === 'wide' ? 'siblings' : 'treeDepth']: size,
      density: kind,
      changed: changes.size,
      ...(shape === 'deep' && size === 1 ? { matchDepth: 1 } : {}),
    },
  });
}

function sibling(size: number, position: Position, shape: Shape): Fixture {
  const edited = positionIndex(size, position);
  const markup = (edit: boolean) =>
    list(
      range(size).map((key, i) =>
        keyed(key, content(edit && i === edited ? 'Updated' : `Row ${key}`, shape)),
      ),
    );
  return fixture(`sibling/${size}/${position}/${shape}`, markup(false), markup(true), {
    quick: position === 'middle',
    retain: range(size),
    dimensions: { siblings: size, position, shape, changed: 1, key: 'id' },
  });
}

function matchDepth(depth: number, match: number): Fixture {
  const markup = (edit: boolean) =>
    branch(
      range(depth).map((key, i) =>
        i + 1 === match
          ? `<span id="${id('match')}">${edit ? 'Updated' : 'Original'}</span>`
          : `<span>Level ${key}</span>`,
      ),
    );
  return fixture(`match-depth/${depth}/at-${match}`, markup(false), markup(true), {
    quick: depth === 7,
    retain: ['match'],
    identity: 'unchanged',
    dimensions: { treeDepth: depth, matchDepth: match, changed: 1 },
  });
}

function keyMode(mode: 'id' | 'data-key' | 'position', shape: Shape, move = false): Fixture {
  const keys = range(10);
  const match = keys[Math.floor(keys.length / 2)];
  const after = move ? [match, ...keys.filter((key) => key !== match)] : keys;
  const markup = (rows: string[], edit: boolean) =>
    list(
      rows.map((key) => {
        const attribute = mode === 'position' ? '' : ` ${mode}="${id(key)}"`;
        return `<li${attribute}>${content(edit && !move && key === match ? 'Updated' : `Row ${key}`, shape)}</li>`;
      }),
    );
  return fixture(
    `key-mode/${mode}/${shape}/${move ? 'move' : 'edit'}`,
    markup(keys, false),
    markup(after, true),
    {
      quick: shape === 'leaf' || (move && mode === 'data-key'),
      ...(mode === 'position' ? { identity: 'unchanged' } : { retain: keys }),
      ...(mode === 'data-key' ? { key: 'data-key' } : {}),
      dimensions: {
        key: mode,
        shape,
        siblings: keys.length,
        changed: move ? 0 : 1,
        move: String(move),
      },
    },
  );
}

function attributes(count: number, shape: Shape, mixed = false): Fixture {
  const markup = (edit: boolean) => {
    const attributes = range(12).map((key, i) => {
      if (!edit || i >= count) return `data-attr-${key}="old"`;
      return mixed && i % 2 === 0 ? `data-new-${key}="added"` : `data-attr-${key}="new"`;
    });
    return `<article id="${id('match')}" ${attributes.join(' ')}>${content('Message', shape)}</article>`;
  };
  return fixture(
    `attributes/${shape}/${mixed ? 'mixed' : 'update'}-${count}`,
    markup(false),
    markup(true),
    {
      quick: shape === 'leaf' && (count === 1 || count === 12),
      retain: ['match'],
      identity: 'unchanged',
      dimensions: {
        shape,
        attributes: 12,
        changedValues: mixed ? Math.floor(count / 2) : count,
        added: mixed ? Math.ceil(count / 2) : 0,
        removed: mixed ? Math.ceil(count / 2) : 0,
      },
    },
  );
}

const validation = (tag: 'input' | 'textarea', problem = '', other = '') => {
  const attrs = `id="${id('field')}"${problem ? ' aria-invalid="true"' : ''}`;
  const control =
    tag === 'input' ? `<input ${attrs} value="server">` : `<textarea ${attrs}>server</textarea>`;
  return `<form>${control}${problem ? `<p role="alert">${problem}</p>` : ''}${other}</form>`;
};

function controls(name: string, before: string, after: string, retain: string[]): Fixture {
  return fixture(`form/${name}`, `<form>${before}</form>`, `<form>${after}</form>`, {
    quick: true,
    controls: true,
    retain,
    dimensions: { form: name, state: 'server' },
  });
}

const toggle = (type: 'checkbox' | 'radio', key: string, checked: boolean) =>
  `<input type="${type}" id="${id(key)}" name="choice"${checked ? ' checked' : ''}>`;
const select = (selected: string[], multiple = false) =>
  `<select id="${id('select')}"${multiple ? ' multiple' : ''}>${['a', 'b', 'c'].map((key) => `<option value="${key}"${selected.includes(key) ? ' selected' : ''}>${key}</option>`).join('')}</select>`;

function sequenceList(size: number): Fixture {
  const keys = range(size);
  const middle = Math.floor(size / 2);
  const first = keys.map((key, i) => keyed(key, i === middle ? 'First edit' : key));
  const second = keys.map((key, i) =>
    keyed(key, i === middle ? 'First edit' : i === size - 1 ? 'Second edit' : key),
  );
  return fixture(`sequence/list-${size}`, list(keys.map((key) => keyed(key))), list(first), {
    quick: size === 10,
    next: list(second),
    retain: keys,
    dimensions: { siblings: size, updates: 2, changedPerUpdate: 1 },
  });
}

interface CheckoutState {
  delivery?: 'standard' | 'pickup';
  notes?: string;
  disableSome?: boolean;
}

function checkout({
  delivery = 'standard',
  notes = 'Leave at reception.',
  disableSome = false,
}: CheckoutState = {}): string {
  const disabled = disableSome ? ' disabled' : '';
  return `<form id="${id('checkout')}" method="post">
  <fieldset>
    <legend>Contact</legend>
    <label>Name <input name="name" autocomplete="name" value="Alex Martin" required></label>
    <label>Email <input name="email" type="email" value="alex@example.test" required${disabled}></label>
    <label>Phone <input name="phone" type="tel" value="555-0104"></label>
  </fieldset>
  <fieldset>
    <legend>Delivery</legend>
    <label>Address <input name="address" autocomplete="street-address" value="14 Oak Street"></label>
    <label>Postcode <input name="postalCode" value="75001"></label>
    <label>Delivery method <select name="delivery"${disabled}>
      <option value="standard"${delivery === 'standard' ? ' selected' : ''}>Standard</option>
      <option value="express">Express</option>
      <option value="pickup"${delivery === 'pickup' ? ' selected' : ''}>Pickup</option>
    </select></label>
    <label>Instructions <textarea name="notes" rows="3"${disabled}>${notes}</textarea></label>
  </fieldset>
  <fieldset>
    <legend>Notifications</legend>
    <label><input name="receipt" type="checkbox" checked> Email receipt</label>
    <label><input name="contact" type="radio" value="email" checked> Email</label>
    <label><input name="contact" type="radio" value="phone"> Phone</label>
  </fieldset>
  <button name="submit" type="submit"${disabled}>Place order</button>
  <button name="cancel" type="reset">Reset</button>
</form>`;
}

const checkoutCases = [
  ['unchanged', {}, 0],
  ['selected-option-only', { delivery: 'pickup' }, 1],
  ['textarea-content-only', { notes: 'Ring the bell.\nUse the side entrance.' }, 1],
  ['disable-some', { disableSome: true }, 4],
] as const;

const optionKey = (key: string) => `result-${key}`;

function autocomplete(results: string[], active?: string) {
  const activeOption = active ? ` aria-activedescendant="${id(optionKey(active))}"` : '';
  return `<label for="${id('query')}">Search locations</label>
<input id="${id('query')}" name="query" role="combobox" value="Pa" autocomplete="off"
       aria-autocomplete="list" aria-expanded="${results.length > 0}" aria-controls="${id('results')}"${activeOption}>
<ul id="${id('results')}" role="listbox" aria-label="Locations"${results.length ? '' : ' hidden'}>
  ${results.map((key) => `<li id="${id(optionKey(key))}" role="option" aria-selected="${key === active}"><span>Location ${key}</span> <small>Pickup point</small></li>`).join('')}
</ul>
<p role="status">${results.length ? `${results.length} locations` : 'No locations found'}</p>`;
}

const initialResults = range(24);
const narrowResults = ['2', '4', '6', '8', '10', '12', '14', '16'];

function autocompleteCase(name: string, results: string[], active: string, next?: string): Fixture {
  return fixture(
    `historic/autocomplete/${name}`,
    autocomplete(initialResults, '2'),
    autocomplete(results, active),
    {
      quick: false,
      form: true,
      activeValue: 'Paris',
      retain: [
        'query',
        'results',
        ...results.filter((key) => !next && initialResults.includes(key)).map(optionKey),
      ],
      ...(next === undefined ? {} : { next }),
      dimensions: { resultsBefore: initialResults.length, resultsAfter: results.length },
    },
  );
}

function choiceForm(size: number, selected: number, type: 'select' | 'radio') {
  const choices = range(size);
  const select = `<label>Pickup location <select name="location">
    ${choices.map((key) => `<option value="${key}"${Number(key) === selected ? ' selected' : ''}>Location ${Number(key) + 1}</option>`).join('')}
  </select></label>`;
  const radios = `<fieldset><legend>Pickup location</legend>
    ${choices.map((key) => `<label><input type="radio" name="location" value="${key}"${Number(key) === selected ? ' checked' : ''}>Location ${Number(key) + 1}</label>`).join('')}
  </fieldset>`;
  return `<form><label>Contact name <input name="name" autocomplete="name" value="Alex Martin"></label>
    ${type === 'select' ? select : radios}<button type="submit">Save pickup location</button>
  </form>`;
}

function choiceCase(type: 'select' | 'radio', size: number): Fixture {
  return fixture(
    `historic/choice/${type}-${size}`,
    choiceForm(size, 1, type),
    choiceForm(size, size - 2, type),
    {
      quick: false,
      controls: true,
      identity: 'unchanged',
      dimensions: { choices: size, selectedBefore: 1, selectedAfter: size - 2 },
    },
  );
}

const validationFields = [
  ['name', 'Name', 'text', 'Alex', 'name'],
  ['email', 'Email', 'email', 'alex@', 'email'],
  ['phone', 'Phone', 'tel', '555', 'tel'],
  ['street', 'Street address', 'text', '14 Oak Street', 'street-address'],
  ['postcode', 'Postal code', 'text', '750', 'postal-code'],
  ['city', 'City', 'text', 'Paris', 'address-level2'],
] as const;

type Errors = Partial<Record<(typeof validationFields)[number][0], string>>;

function validationForm(errors: Errors) {
  return `<form>
  <p role="status">${Object.keys(errors).length ? `Check ${Object.keys(errors).length} fields` : ''}</p>
  ${validationFields
    .map(([key, label, type, value, autocomplete]) => {
      const error = errors[key];
      return `<div><label for="${id(key)}">${label}</label>
      <input id="${id(key)}" name="${key}" type="${type}" value="${value}" autocomplete="${autocomplete}" required${error ? ` aria-invalid="true" aria-describedby="${id(`error-${key}`)}"` : ''}>
      ${error ? `<p id="${id(`error-${key}`)}">${error}</p>` : ''}
    </div>`;
    })
    .join('')}
  <button type="submit">Save address</button>
</form>`;
}

const firstErrors = {
  name: 'Enter your full name.',
  email: 'Enter a complete email address.',
  postcode: 'Enter a five-digit postal code.',
};
const nextErrors = {
  email: 'Use a different email address.',
  street: 'Include the apartment number.',
  postcode: firstErrors.postcode,
};

function collection(rows: string[]) {
  return `<form><fieldset><legend>Attendees</legend>
    ${rows
      .map(
        (row) => `<div id="${id(`attendee-${row}`)}">
      <label>Name <input name="attendees[${row}][name]" value="Attendee ${Number(row) + 1}"></label>
      <label>Email <input type="email" name="attendees[${row}][email]" value="attendee${row}@example.test"></label>
      <label>Ticket <select name="attendees[${row}][ticket]"><option value="standard" selected>Standard</option><option value="guest">Guest</option></select></label>
      <button type="button">Remove attendee</button>
    </div>`,
      )
      .join('')}
  </fieldset><button type="submit">Save attendees</button></form>`;
}

const attendees = range(22);
const attendeeCases: [string, string[]][] = [
  ['add-row', [...attendees, '22']],
  ['remove-middle-row', attendees.filter((key) => key !== '11')],
];

function dashboard(queues: number, orders: number) {
  return `<h1>Order dashboard</h1>
  ${range(queues)
    .map(
      (key) => `<section id="${id(`panel-${key}`)}"><h2>Queue ${Number(key) + 1}</h2>
    <ul>${range(orders)
      .map(
        (order) =>
          `<li><a href="/orders/${key}-${order}">Order ${key}-${order}</a> <span>Ready</span> <time datetime="2026-12-08">Today</time></li>`,
      )
      .join('')}</ul>
  </section>`,
    )
    .join('')}`;
}

export const historicFixtures: Fixture[] = [
  autocompleteCase('narrow-results', narrowResults, '6'),
  autocompleteCase('replace-results', ['24', '25', '26', '27', '28', '29', '30', '31'], '24'),
  autocompleteCase('refine-to-empty', narrowResults, '6', autocomplete([])),
  choiceCase('select', 12),
  choiceCase('select', 48),
  choiceCase('radio', 24),
  fixture('historic/validation/show-errors', validationForm({}), validationForm(firstErrors), {
    quick: false,
    form: true,
    controls: true,
    retain: validationFields.map(([key]) => key),
    dimensions: { errorsBefore: 0, errorsAfter: 3 },
  }),
  fixture(
    'historic/validation/update-errors',
    validationForm(firstErrors),
    validationForm(nextErrors),
    {
      quick: false,
      form: true,
      controls: true,
      retain: [...validationFields.map(([key]) => key), 'error-email', 'error-postcode'],
      dimensions: { errorsBefore: 3, errorsAfter: 3 },
    },
  ),
  ...attendeeCases.map(([name, rows]) =>
    fixture(`historic/collection/${name}`, collection(attendees), collection(rows), {
      quick: false,
      controls: true,
      retain: rows.filter((key) => attendees.includes(key)).map((key) => `attendee-${key}`),
      retainDescendants: true,
      dimensions: { rowsBefore: attendees.length, rowsAfter: rows.length },
    }),
  ),
  ...(
    [
      ['compact', 4, 10],
      ['full', 16, 29],
    ] as const
  ).map(([name, queues, orders]) => {
    const markup = dashboard(queues, orders);
    return fixture(`historic/dashboard/${name}-unchanged`, markup, markup, {
      quick: false,
      identity: 'unchanged',
      dimensions: { orders: queues * orders },
    });
  }),
];

type Reorder = 'last-to-first' | 'swap-middle' | 'reverse';

function reorderTable(size: number, order: Reorder): Fixture {
  const keys = range(size);
  const next = [...keys];
  switch (order) {
    case 'last-to-first':
      next.unshift(next.pop()!);
      break;
    case 'swap-middle': {
      const middle = Math.floor(size / 2);
      [next[middle - 1], next[middle]] = [next[middle], next[middle - 1]];
      break;
    }
    case 'reverse':
      next.reverse();
  }
  const rows = new Map(
    keys.map((key, index) => [
      key,
      `<tr id="${id(`row-${key}`)}">
  <th scope="row">Order ${index + 1}</th>
  <td><span class="status">${index % 2 === 0 ? 'Ready' : 'Pending'}</span></td>
  <td>${(12.5 + index).toFixed(2)}</td>
  <td><button type="button">Details</button></td>
</tr>`,
    ]),
  );
  const markup = (order: string[]) => `<table>
  <thead><tr><th>Order</th><th>Status</th><th>Total</th><th>Actions</th></tr></thead>
  <tbody>${order.map((key) => rows.get(key)).join('')}</tbody>
</table>`;
  return fixture(`reorder/table-${size}/${order}`, markup(keys), markup(next), {
    quick: size === 10,
    retain: keys.map((key) => `row-${key}`),
    retainDescendants: true,
    dimensions: { siblings: size, order, contentChanges: 0 },
  });
}

const widths = [5, 10, 50];
const branchDepths = [3, 7];
const widthDensities: Density[] = ['none', 'one', 'all'];
const depthDensities: Density[] = ['none', 'one', 'all'];

const newCases: Fixture[] = [
  fixture('changes/deep-0/none', '', '', {
    quick: true,
    dimensions: { treeDepth: 0, matchDepth: 0, changed: 0 },
  }),
  fixture('changes/deep-0/one', '', '', {
    quick: true,
    rootState: 'updated',
    dimensions: { treeDepth: 0, matchDepth: 0, changed: 1 },
  }),
  changeDensity('deep', 1, 'none'),
  changeDensity('deep', 1, 'one'),
  ...widths.flatMap((size) => {
    const kinds: Density[] = size === 50 ? ['none', 'one', 'few', 'many', 'all'] : widthDensities;
    return kinds.map((kind) => changeDensity('wide', size, kind));
  }),
  ...branchDepths.flatMap((depth) =>
    depthDensities.map((kind) => changeDensity('deep', depth, kind)),
  ),
  ...positions.flatMap((position) => shapeNames.map((shape) => sibling(10, position, shape))),
  ...branchDepths.flatMap((depth) =>
    [1, 3, 7].filter((match) => match <= depth).map((match) => matchDepth(depth, match)),
  ),
  ...(['id', 'data-key', 'position'] as const).map((mode) => keyMode(mode, 'leaf')),
  ...(['id', 'data-key'] as const).map((mode) => keyMode(mode, 'children', true)),
  ...[1, 4, 12].map((count) => attributes(count, 'leaf')),
  attributes(12, 'children'),
  attributes(12, 'leaf', true),
  ...widths.map((size) => reorderTable(size, 'reverse')),
  reorderTable(10, 'last-to-first'),
  reorderTable(10, 'swap-middle'),
  ...checkoutCases.map(([name, state, changed]) =>
    fixture(`form/full/${name}`, checkout(), checkout(state), {
      quick: true,
      identity: 'unchanged',
      controls: true,
      dimensions: { form: 'checkout', controls: 12, changed },
    }),
  ),
  fixture(
    'form/textarea-validation',
    validation('textarea'),
    validation('textarea', 'Check this value'),
    {
      quick: true,
      form: true,
      retain: ['field'],
      dimensions: { form: 'textarea', state: 'active' },
    },
  ),
  controls('checkbox', toggle('checkbox', 'check', false), toggle('checkbox', 'check', true), [
    'check',
  ]),
  controls(
    'radio',
    toggle('radio', 'a', true) + toggle('radio', 'b', false),
    toggle('radio', 'a', false) + toggle('radio', 'b', true),
    ['a', 'b'],
  ),
  controls('select-multiple', select(['a', 'b'], true), select(['b', 'c'], true), ['select']),
  sequenceList(10),
  fixture(
    'sequence/deep-7',
    chain('article', 7, `<p id="${id('match')}">Before</p>`),
    chain('article', 7, `<p id="${id('match')}">First edit</p>`),
    {
      quick: true,
      next: chain('article', 7, `<p id="${id('match')}" class="changed">First edit</p>`),
      retain: ['match'],
      dimensions: { treeDepth: 7, matchDepth: 7, updates: 2 },
    },
  ),
  fixture('sequence/form', validation('input'), validation('input', 'First error'), {
    quick: true,
    next: validation('input', 'Second error', '<button type="submit">Retry</button>'),
    form: true,
    retain: ['field'],
    dimensions: { form: 'input', state: 'active', updates: 2 },
  }),
];

export const fixtures: Fixture[] = [
  fixture('no-match/one', '<p>Before</p>', '<div>After</div>', {
    quick: true,
    identity: 'replaced',
    dimensions: { siblings: 1, treeDepth: 1, sharedIds: 0 },
  }),
  ...widths.map((size) =>
    fixture(
      `no-match/wide-${size}`,
      range(size)
        .map((i) => `<p>Before ${i}</p>`)
        .join(''),
      range(size)
        .map((i) => `<div>After ${i}</div>`)
        .join(''),
      {
        quick: size === 50,
        identity: 'replaced',
        dimensions: { siblings: size, treeDepth: 1, sharedIds: 0 },
      },
    ),
  ),
  ...branchDepths.map((depth) =>
    fixture(
      `no-match/deep-${depth}`,
      chain('article', depth, '<p>Before</p>'),
      chain('section', depth, '<div>After</div>'),
      { quick: depth === 7, identity: 'replaced', dimensions: { treeDepth: depth, sharedIds: 0 } },
    ),
  ),

  oneMatch(10, 'first'),
  oneMatch(10, 'last'),
  fixture(
    'move/between-parents',
    `<ul>${keyed('match')}</ul><ul><li>Other</li></ul>`,
    `<ul></ul><ul><li>Other</li>${keyed('match')}</ul>`,
    {
      quick: false,
      retain: ['match'],
    },
  ),

  ...[10, 50].map((size) => {
    const rows = range(size);
    const kept = rows.filter((_, i) => i % 10 !== 0);
    const before = list(rows.map((key) => keyed(key)));
    return fixture(
      `refresh/insert-remove-${size}`,
      before,
      list([
        ...range(size / 10).map((key) => keyed(`new-${key}`)),
        ...kept.map((key) => keyed(key)),
      ]),
      {
        quick: size === 10,
        retain: kept,
        dimensions: {
          siblings: size,
          sharedIds: kept.length,
          inserted: size - kept.length,
          removed: size - kept.length,
        },
      },
    );
  }),

  fixture(
    'form/validation',
    `<form><input id="${id('field')}" value="server"></form>`,
    `<form><input id="${id('field')}" value="server" aria-invalid="true"><p role="alert">Check this value</p></form>`,
    { quick: true, retain: ['field'], form: true },
  ),
  ...newCases,
  ...historicFixtures,
  ...demoFixtures,
];
