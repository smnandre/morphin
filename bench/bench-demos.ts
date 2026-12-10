import { inventoryCards, ordersPerPage, renderInventory, renderOrders } from '../demos/frames.ts';
import { renderLive, type LiveDemo } from '../demos/live.ts';
import type { Fixture } from './bench-cases.ts';

const prefix = 'bench-INSTANCE-';
const query = (value: string) => new URLSearchParams(value);
const cases = (size: number, key: string, stride = 1) =>
  Array.from({ length: size }, (_, index) => `${key}-${1 + index * stride}`);

function snapshot(
  name: string,
  before: string,
  after: string,
  options: Pick<
    Fixture,
    'retain' | 'retainDescendants' | 'controls' | 'identity' | 'dimensions' | 'next'
  >,
): Fixture {
  return {
    name: `demo/${name}`,
    before,
    after,
    quick: false,
    elements: Math.max(
      ...[before, after, options.next ?? ''].map(
        (markup) => (markup.match(/<[a-z]/g) ?? []).length,
      ),
    ),
    ...options,
  };
}

function live(
  kind: LiveDemo,
  before = '',
  after = '',
  options: Parameters<typeof snapshot>[3] = {},
) {
  const name = kind === 'catalog' && after.includes('page=') ? 'catalog-page' : kind;
  return snapshot(
    name,
    renderLive(kind, query(before), prefix),
    renderLive(kind, query(after), prefix),
    options,
  );
}

export const demoFixtures: Fixture[] = [
  live('catalog', '', 'category=Lighting', {
    controls: true,
    retain: [...cases(4, 'product', 3), 'catalog-query', 'catalog-category'],
  }),
  live('catalog', 'category=Lighting', 'category=Lighting&page=2', {
    controls: true,
    retain: ['catalog-query', 'catalog-category'],
  }),
  live(
    'dependent',
    'depot=north&bay=N-02&note=Call%20on%20arrival',
    'depot=coast&bay=N-02&note=Call%20on%20arrival',
    {
      controls: true,
      retain: ['depot', 'bay', 'routing-note'],
    },
  ),
  live('inline', 'mode=edit', 'action=save&value=', {
    controls: true,
    retain: ['record', 'other-record'],
    next: renderLive('inline', query('action=save&value=Coastal+depot+supplies'), prefix),
  }),
  live('invoice', '', 'action=add&line=1&line=2&line=3&quantity-1=3', {
    controls: true,
    retain: ['line-1', 'line-3'],
    retainDescendants: true,
    next: renderLive(
      'invoice',
      query('action=remove-2&line=1&line=2&line=3&line=4&quantity-1=3'),
      prefix,
    ),
  }),
  snapshot(
    'frames/queue-reverse',
    renderOrders(query(''), prefix),
    renderOrders(query('sort=desc&page=3'), prefix),
    {
      retain: cases(ordersPerPage, 'order'),
      retainDescendants: true,
      dimensions: { frameRows: ordersPerPage },
    },
  ),
  snapshot(
    'frames/queue-page',
    renderOrders(query(''), prefix),
    renderOrders(query('page=2'), prefix),
    {
      dimensions: { frameRows: ordersPerPage },
    },
  ),
  snapshot(
    'frames/inventory-refresh',
    renderInventory(query(''), prefix),
    renderInventory(query('revision=1'), prefix),
    {
      identity: 'unchanged',
      dimensions: { frameCards: inventoryCards },
    },
  ),
];
