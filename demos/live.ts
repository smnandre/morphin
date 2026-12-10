import { html, integer, link, option, usd } from './html.ts';

export const liveDemos = {
  catalog: {
    title: 'Filter and paginate a catalog',
    label: 'Live catalog',
    description: 'Search as you type, narrow by category, or move to the next page.',
  },
  dependent: {
    title: 'Choose a depot and loading bay',
    label: 'Dependent fields',
    description: 'Change the depot to reload its bays and any additional routing fields.',
  },
  inline: {
    title: 'Edit a record in place',
    label: 'Inline editing',
    description: 'Edit the label and submit an empty value to see validation inside the record.',
  },
  invoice: {
    title: 'Recalculate an invoice',
    label: 'Invoice lines',
    description: 'Add or remove lines and change quantities. The server recalculates the total.',
  },
} as const;

export type LiveDemo = keyof typeof liveDemos;

const categories = ['Lighting', 'Furniture', 'Textiles'];
const productNames = [
  'Studio lamp',
  'Oak stool',
  'Linen cushion',
  'Arc lamp',
  'Low table',
  'Wool throw',
];
const products = Array.from({ length: 96 }, (_, index) => ({
  id: index + 1,
  name: `${productNames[index % productNames.length]} ${String(index + 1).padStart(2, '0')}`,
  category: categories[index % categories.length],
  price: 2500 + index * 153,
}));

function catalog(query: URLSearchParams, id: (key: string) => string) {
  const term = query.get('q')?.slice(0, 60) ?? '';
  const category = categories.find((value) => value === query.get('category')) ?? '';
  const matches = products.filter(
    (item) =>
      (!category || item.category === category) &&
      item.name.toLowerCase().includes(term.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(matches.length / 12));
  const page = integer(query.get('page'), 1, 1, pages);
  const items = matches.slice(12 * (page - 1), 12 * page);
  const pageLink = (target: number, text: string) =>
    `<a class="button secondary" href="${link('/catalog', { q: term, category, page: target })}" data-live-link>${text}</a>`;

  return `<search>
    <form action="/catalog" class="toolbar" data-live-form>
      <label for="${id('catalog-query')}">Search products
        <input type="search" id="${id('catalog-query')}" name="q" value="${html(term)}" data-live-input>
      </label>
      <div class="field"><label for="${id('catalog-category')}">Category</label>
        <select id="${id('catalog-category')}" name="category" data-live-change>
          ${option('', 'All categories', category)}${categories.map((value) => option(value, value, category)).join('')}
        </select>
      </div>
      <button type="submit">Apply filters</button>
    </form>
  </search>
  <p class="result" role="status">${matches.length} products · Page ${page} of ${pages}</p>
  <div class="table-wrap" role="region" aria-label="Catalog results" tabindex="0">
    <table><thead><tr><th scope="col">Product</th><th scope="col">Category</th><th scope="col">Unit price</th></tr></thead>
    <tbody>${items.map((item) => `<tr id="${id(`product-${item.id}`)}"><th scope="row">${item.name}</th><td>${item.category}</td><td>${usd.format(item.price / 100)}</td></tr>`).join('')}
      ${items.length ? '' : '<tr><td colspan="3">No matching products.</td></tr>'}
    </tbody></table>
  </div>
  <nav class="pager" aria-label="Catalog pages">
    ${page > 1 ? pageLink(page - 1, 'Previous page') : ''}${page < pages ? pageLink(page + 1, 'Next page') : ''}
  </nav>`;
}

const bays = {
  north: ['N-01', 'N-02', 'N-03', 'N-04', 'N-05', 'N-06'],
  river: ['R-01', 'R-02', 'R-03', 'R-04', 'R-05', 'R-06'],
  coast: ['C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06'],
};
const depots = { north: 'North depot', river: 'Riverside depot', coast: 'Coastal depot' };

function dependent(query: URLSearchParams, id: (key: string) => string) {
  const depot =
    (Object.keys(bays) as (keyof typeof bays)[]).find((key) => key === query.get('depot')) ??
    'north';
  const bay = bays[depot].find((key) => key === query.get('bay')) ?? bays[depot][0];
  const note = query.get('note')?.slice(0, 100) ?? '';
  return `<form action="/dependent" class="stack fields" data-live-form>
    <div class="field"><label for="${id('depot')}">Depot</label>
      <select id="${id('depot')}" name="depot" data-live-change>
        ${Object.entries(depots)
          .map(([value, name]) => option(value, name, depot))
          .join('')}
      </select>
    </div>
    <div class="field"><label for="${id('bay')}">Loading bay</label>
      <select id="${id('bay')}" name="bay" data-live-change>${bays[depot].map((value) => option(value, value, bay)).join('')}</select>
    </div>
    ${
      depot === 'coast'
        ? `<label for="${id('gate')}">Gate reference
      <input id="${id('gate')}" name="gate" maxlength="24" value="${html(query.get('gate')?.slice(0, 24) ?? '')}">
    </label>`
        : ''
    }
    <label for="${id('routing-note')}">Routing note
      <textarea id="${id('routing-note')}" name="note" maxlength="100" rows="3">${html(note)}</textarea>
    </label>
    <button type="submit">Update route</button>
  </form>
  <p class="result" role="status">${depots[depot]} · Bay ${bay}</p>`;
}

function inline(query: URLSearchParams, id: (key: string) => string) {
  const label = query.get('label')?.slice(0, 60) ?? 'North depot supplies';
  const save = query.get('action') === 'save';
  const value = save ? (query.get('value')?.slice(0, 60).trim() ?? '') : label;
  const invalid = save && value === '';
  const editing = query.get('mode') === 'edit' || invalid;
  const form = `<form action="/inline" novalidate data-live-form class="stack fields">
    <input type="hidden" name="label" value="${html(label)}">
    <label for="${id('label-field')}">Record label
      <input id="${id('label-field')}" name="value" value="${html(value)}" maxlength="60" required${invalid ? ` aria-invalid="true" aria-describedby="${id('label-error')}"` : ''}>
    </label>
    ${invalid ? `<p class="error" id="${id('label-error')}">Enter a label for this record.</p>` : ''}
    <div class="toolbar">
      <button type="submit" name="action" value="save">Save label</button>
      <a href="${link('/inline', { label })}" data-live-link>Cancel</a>
    </div>
  </form>`;

  return `<article id="${id('record')}" class="record">
    <h2>Supply list</h2>
    ${
      editing
        ? form
        : `<p id="${id('record-label')}">${html(value)}</p>
      <a class="button secondary" href="${link('/inline', { mode: 'edit', label: value })}" data-live-link>Edit label</a>`
    }
    <p class="result" role="status">${invalid ? 'Check the record label.' : save ? 'Label updated.' : ''}</p>
  </article>
  <article id="${id('other-record')}" class="record"><h2>Shipment reference</h2><p>WH-2048</p></article>`;
}

const lineProducts = [
  { title: 'Packing kit', price: 1450 },
  { title: 'Pallet sleeve', price: 3800 },
  { title: 'Shipping label roll', price: 925 },
];

function invoice(query: URLSearchParams, id: (key: string) => string) {
  const submitted = query.getAll('line');
  const previous = submitted.length ? submitted : ['1', '2', '3'];
  const keys = [...new Set(previous.filter((key) => /^[1-9]\d{0,3}$/.test(key)))].slice(0, 16);
  const action = query.get('action') ?? '';
  const rows = keys.filter((key) => action !== `remove-${key}`);
  let next = Math.max(
    integer(query.get('next'), 4, 4, 9999),
    ...keys.map(Number).map((value) => value + 1),
  );
  if (action === 'add' && rows.length < 16 && next < 9999) rows.push(String(next++));
  const items = rows.map((key) => ({
    key,
    quantity: integer(query.get(`quantity-${key}`), 1, 1, 99),
    ...lineProducts[(Number(key) - 1) % lineProducts.length],
  }));
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);

  return `<form action="/invoice" data-live-form class="stack">
    <input type="hidden" name="next" value="${next}">
    <input type="hidden" name="line" value="empty">
    <div class="table-wrap" role="region" aria-label="Invoice lines" tabindex="0"><table>
      <thead><tr><th scope="col">Item</th><th scope="col">Unit price</th><th scope="col">Quantity</th><th scope="col">Line total</th><th scope="col">Action</th></tr></thead>
      <tbody>${items
        .map(
          (item) => `<tr id="${id(`line-${item.key}`)}">
        <th scope="row">${item.title}<input type="hidden" name="line" value="${item.key}"></th>
        <td>${usd.format(item.price / 100)}</td>
        <td><input aria-label="Quantity for ${item.title}, line ${item.key}" name="quantity-${item.key}" type="number" min="1" max="99" value="${item.quantity}" data-live-change></td>
        <td>${usd.format((item.price * item.quantity) / 100)}</td>
        <td><button class="secondary" type="submit" name="action" value="remove-${item.key}" aria-label="Remove line ${item.key}">Remove</button></td>
      </tr>`,
        )
        .join('')}${items.length ? '' : '<tr><td colspan="5">No line items.</td></tr>'}</tbody>
    </table></div>
    <div class="invoice-total">
      <button class="secondary" type="submit" name="action" value="add"${rows.length >= 16 || next >= 9999 ? ' disabled' : ''}>Add line</button>
      <button type="submit">Recalculate</button>
      <p class="result" role="status">Total <strong>${usd.format(total / 100)}</strong></p>
    </div>
  </form>`;
}

const renderers = { catalog, dependent, inline, invoice };

export function renderLive(kind: LiveDemo, query = new URLSearchParams(), prefix = '') {
  return `<section class="workload" id="${prefix + kind}-demo" data-live-demo>
    ${renderers[kind](query, (key) => prefix + key)}
  </section>`;
}
