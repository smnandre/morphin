import { integer, link, option, usd } from './html.ts';

export const ordersPerPage = 250;
export const inventoryCards = 120;

const teams = ['North depot', 'Riverside depot', 'Coastal depot'];
const accounts = [
  'Briar Supply',
  'Northstar Works',
  'Alder Studio',
  'Ridge Outfitters',
  'Field Office',
];
const statuses = ['Ready', 'Packing', 'On hold'];
const orderIds = Array.from({ length: ordersPerPage * 3 }, (_, index) => index + 1);

export function renderOrders(query = new URLSearchParams(), prefix = '') {
  const sort = query.get('sort') === 'desc' ? 'desc' : 'asc';
  const status = statuses.find((value) => value === query.get('status')) ?? '';
  const matches = orderIds.filter(
    (id) => !status || statuses[(id - 1) % statuses.length] === status,
  );
  if (sort === 'desc') matches.reverse();
  const maxPage = Math.ceil(matches.length / ordersPerPage);
  const page = integer(query.get('page'), 1, 1, maxPage);
  const orders = matches.slice(ordersPerPage * (page - 1), ordersPerPage * page);
  const href = (target: number, order: string = sort) =>
    link('/orders', { sort: order, status, page: target });
  const retainedSortPage = maxPage - page + 1;
  return `<turbo-frame id="${prefix}orders-frame" data-morphin-frame aria-labelledby="${prefix}orders-title">
    <div class="frame-head">
      <div><h2 id="${prefix}orders-title">Order queue</h2><p class="result" role="status">${orders.length} of ${matches.length} orders · Page ${page} of ${maxPage} · ${sort === 'asc' ? 'First to last' : 'Last to first'}</p></div>
      <a class="button secondary" href="${href(retainedSortPage, sort === 'asc' ? 'desc' : 'asc')}">Reverse order</a>
    </div>
    <search><form action="/orders" class="toolbar" aria-label="Filter the order queue">
      <input type="hidden" name="sort" value="${sort}">
      <div class="field"><label for="${prefix}order-status">Status</label>
        <select id="${prefix}order-status" name="status">${option('', 'All statuses', status)}${statuses.map((value) => option(value, value, status)).join('')}</select>
      </div>
      <button type="submit">Apply status</button>
    </form></search>
    <div class="table-wrap queue" role="region" aria-label="Orders" tabindex="0">
      <table>
        <thead><tr><th scope="col">Order</th><th scope="col">Account</th><th scope="col">Depot</th><th scope="col">Status</th><th scope="col">Units</th><th scope="col">Value</th><th scope="col">ETA</th></tr></thead>
        <tbody>${orders
          .map((id) => {
            const state = statuses[(id - 1) % statuses.length];
            return `<tr id="${prefix}order-${id}">
            <th scope="row">WH-${String(2000 + id)}</th><td><strong>${accounts[id % accounts.length]}</strong><small>Account ${10 + (id % 17)}</small></td>
            <td>${teams[(id + 1) % teams.length]}</td><td><span class="status" data-state="${state}">${state}</span></td>
            <td>${1 + (id % 36)}</td><td>${usd.format(40 + id * 3.65)}</td><td><time datetime="2026-12-${String(10 + (id % 12))}">${10 + (id % 12)} Dec</time></td>
          </tr>`;
          })
          .join('')}</tbody>
      </table>
    </div>
    <nav class="pager" aria-label="Order pages">
      ${page > 1 ? `<a class="button secondary" href="${href(page - 1)}">Previous orders</a>` : ''}
      ${page < maxPage ? `<a class="button secondary" href="${href(page + 1)}">Next orders</a>` : ''}
    </nav>
  </turbo-frame>`;
}

const zones = ['Inbound', 'Bulk storage', 'Picking', 'Packing', 'Outbound', 'Returns'];
const names = ['Cartons', 'Packing paper', 'Labels', 'Tape', 'Mailers', 'Protective sleeves'];

export function renderInventory(query = new URLSearchParams(), prefix = '') {
  const revision = integer(query.get('revision'), 0, 0, 9999);
  return `<turbo-frame id="${prefix}inventory-frame" data-morphin-frame aria-labelledby="${prefix}inventory-title">
    <div class="frame-head">
      <div><h2 id="${prefix}inventory-title">Inventory dashboard</h2><p class="result" role="status">${inventoryCards} stock locations · Revision ${revision}</p></div>
      <a class="button secondary" href="${link('/inventory', { revision: (revision + 1) % 10000 })}">Refresh stock</a>
    </div>
    ${zones
      .map(
        (zone, index) => `<section class="zone" aria-labelledby="${prefix}zone-${index}">
      <h3 id="${prefix}zone-${index}">${zone}</h3>
      <ul class="inventory">
        ${Array.from({ length: inventoryCards / zones.length }, (_, position) => {
          const key = index * (inventoryCards / zones.length) + position + 1;
          const stock = key % 13 === 0 ? 8 + (revision % 5) : 14 + ((key * 13) % 88);
          const state = stock < 11 ? 'Low stock' : 'In stock';
          return `<li id="${prefix}stock-${key}"><article>
            <header><h4>${names[(key - 1) % names.length]}</h4><small>${zone} · Slot ${position + 1}</small></header>
            <p><strong>${stock}</strong> units <span class="status" data-state="${state}">${state}</span></p>
          </article></li>`;
        }).join('')}
      </ul>
    </section>`,
      )
      .join('')}
  </turbo-frame>`;
}
