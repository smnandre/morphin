import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createDemoServer } from '../demos/server.ts';
import { inventoryCards, ordersPerPage } from '../demos/frames.ts';

const server = createDemoServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
try {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    page.setDefaultTimeout(7500);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const status = (text: string) => page.getByRole('status').filter({ hasText: text }).waitFor();

    await page.goto(origin);
    await status('96 products');
    const product = await page.locator('#product-1').elementHandle();
    const search = page.getByRole('searchbox', { name: 'Search products' });
    await search.fill('Studio lamp');
    await status('16 products');
    assert(await product.evaluate((node) => node === document.getElementById('product-1')));
    assert(await search.evaluate((node) => node === document.activeElement));
    await page.getByRole('link', { name: 'Next page' }).click();
    await status('Page 2 of 2');
    assert.equal(await page.locator('tbody tr').count(), 4);

    await page.goto(origin + '/dependent');
    await page.getByLabel('Routing note').fill('Use loading entrance');
    await page.getByLabel('Depot', { exact: true }).selectOption('coast');
    await status('Coastal depot · Bay C-01');
    assert.equal(await page.getByLabel('Loading bay').inputValue(), 'C-01');
    assert.equal(await page.getByLabel('Routing note').inputValue(), 'Use loading entrance');
    await page.getByLabel('Gate reference').waitFor();
    await page.getByLabel('Depot', { exact: true }).selectOption('river');
    await status('Riverside depot · Bay R-01');
    await page.getByLabel('Gate reference').waitFor({ state: 'detached' });

    await page.goto(origin + '/inline');
    await page.getByRole('link', { name: 'Edit label' }).click();
    const label = page.getByLabel('Record label');
    await label.fill('');
    await page.getByRole('button', { name: 'Save label' }).click();
    await page.getByText('Enter a label for this record.').waitFor();
    assert.equal(await label.getAttribute('aria-invalid'), 'true');
    assert(await label.evaluate((node) => node === document.activeElement));
    await label.fill('<New label>');
    await page.getByRole('button', { name: 'Save label' }).click();
    await page.getByText('<New label>', { exact: true }).waitFor();
    assert.equal(await page.locator('new-label').count(), 0);

    await page.goto(origin + '/invoice');
    const item = await page.locator('#line-1').elementHandle();
    const quantity = page.getByRole('spinbutton', { name: /Packing kit, line 1/ });
    await quantity.fill('3');
    await quantity.press('Tab');
    await status('$90.75');
    await page.getByRole('button', { name: 'Add line' }).click();
    await page.locator('#line-4').waitFor();
    await status('$105.25');
    await page.getByRole('button', { name: 'Remove line 2' }).click();
    await page.locator('#line-2').waitFor({ state: 'detached' });
    await status('$67.25');
    assert(await item.evaluate((node) => node === document.getElementById('line-1')));

    await page.goto(origin + '/frames');
    await page.waitForFunction(() => Boolean(customElements.get('turbo-frame')));
    assert.equal(await page.locator('#orders-frame tbody tr').count(), ordersPerPage);
    assert.equal(await page.locator('#inventory-frame li').count(), inventoryCards);
    const order = await page.locator('#order-1').elementHandle();
    const inventory = await page.locator('#inventory-frame').elementHandle();
    const card = await page.locator('#stock-13').elementHandle();
    const scratch = page.getByLabel('Scratch note');
    await scratch.fill('Retain outside both frames');
    const orderRequest = page.waitForRequest(
      (request) => new URL(request.url()).pathname === '/orders',
    );
    await page.getByRole('link', { name: 'Reverse order' }).click();
    assert.equal((await orderRequest).headers()['turbo-frame'], 'orders-frame');
    await status('Last to first');
    assert.equal(
      await page.locator('#orders-frame tbody tr').first().getAttribute('id'),
      'order-250',
    );
    assert(await order.evaluate((node) => node === document.getElementById('order-1')));
    assert(await inventory.evaluate((node) => node === document.getElementById('inventory-frame')));
    assert.equal(await scratch.inputValue(), 'Retain outside both frames');
    const inventoryRequest = page.waitForRequest(
      (request) => new URL(request.url()).pathname === '/inventory',
    );
    await page.getByRole('link', { name: 'Refresh stock' }).click();
    assert.equal((await inventoryRequest).headers()['turbo-frame'], 'inventory-frame');
    await status('Revision 1');
    assert.match(await page.locator('#stock-13').textContent(), /9 units/);
    assert(await card.evaluate((node) => node === document.getElementById('stock-13')));
    assert(await order.evaluate((node) => node === document.getElementById('order-1')));
    assert.equal(new URL(page.url()).pathname, '/frames');
    assert.equal(await scratch.inputValue(), 'Retain outside both frames');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    const fallback = await fetch(origin + '/orders?page=2');
    const markup = await fallback.text();
    assert.match(markup, /<!doctype html>/);
    assert.match(markup, /id="order-251"/);
    assert.match(markup, /id="inventory-frame"/);
    assert.deepEqual(errors, []);
    console.log(
      `Chromium ${browser.version()} verified four server-rendered workflows and two independent Turbo Frames.`,
    );
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
