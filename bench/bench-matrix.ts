import { fixtures, type Fixture } from './bench-cases.ts';

const widths = [5, 10, 50];
const depths = [1, 3, 7];
const inputs = ['html', 'dom'] as const;
const keys = ['id', 'position'] as const;
const attributes = ['none', 'several'] as const;
const matchRates = { none: 0, few: 20, many: 80, all: 100 } as const;
type Rate = keyof typeof matchRates;
type Placement = 'none' | 'same-level' | 'bottom' | 'spread';
type Workload = 'edit-few' | 'edit-all' | 'unchanged' | 'reorder';

interface Situation {
  width: number;
  depth: number;
  rate: Rate;
  placement: Placement;
  workload: Workload;
}

function evenlySpaced(size: number, count: number) {
  return new Set(Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * size) / count)));
}

function candidateDepth(situation: Situation, index: number) {
  if (situation.placement === 'bottom') return situation.depth;
  if (situation.placement === 'spread')
    return [1, Math.ceil(situation.depth / 2), situation.depth][index % 3];
  return 1;
}

function treeFixture(
  s: Situation,
  key: (typeof keys)[number],
  attrs: (typeof attributes)[number],
  input: (typeof inputs)[number],
): Fixture {
  const indexes = Array.from({ length: s.width }, (_, i) => i);
  const shared = evenlySpaced(s.width, Math.round((s.width * matchRates[s.rate]) / 100));
  const sharedPositions = new Map([...shared].map((index, position) => [index, position]));
  const edits = s.workload.startsWith('edit-');
  const changed =
    s.workload === 'edit-few'
      ? evenlySpaced(s.width, Math.max(1, Math.round(s.width / 10)))
      : new Set(indexes);
  const branches = (after: boolean) => {
    const order = after && s.workload === 'reorder' ? [...indexes].reverse() : indexes;
    return order
      .map((index) => {
        const retained = shared.has(index);
        const tag = retained ? 'section' : after ? 'aside' : 'article';
        const rowKey = retained ? `row-${index}` : `${after ? 'new' : 'old'}-${index}`;
        const id = key === 'id' ? ` id="bench-INSTANCE-${rowKey}"` : '';
        const updated = after && edits && changed.has(index);
        const state = updated ? 'updated' : 'original';
        const detail =
          attrs === 'several'
            ? ` class="row ${state}" title="Row ${index}" data-state="${state}" aria-label="Row ${index}"`
            : '';
        const at = candidateDepth(s, sharedPositions.get(index) ?? index);
        let inner = `${updated ? 'Updated' : 'Original'} ${index}`;
        for (let depth = s.depth; depth >= 1; depth--) {
          inner = depth === at ? `<${tag}${id}${detail}>${inner}</${tag}>` : `<div>${inner}</div>`;
        }
        return inner;
      })
      .join('');
  };
  const before = `<main>${branches(false)}</main>`;
  const after = `<main>${branches(true)}</main>`;
  return {
    name: `matrix/${s.workload}/d${s.depth}/w${s.width}/${s.rate}/${s.placement}/${key}/${attrs}/${input}`,
    before,
    after,
    input,
    elements: 1 + s.width * s.depth,
    quick: false,
    ...(key === 'id' && shared.size
      ? { retain: [...shared].map((i) => `row-${i}`), retainDescendants: s.workload === 'reorder' }
      : {}),
    ...(key === 'position' && shared.size ? { positionalMatches: 'section' } : {}),
    dimensions: {
      workload: s.workload,
      treeDepth: s.depth,
      siblings: s.width,
      matchRate: matchRates[s.rate],
      sharedRows: shared.size,
      placement: s.placement,
      key,
      attributes: attrs,
      input,
    },
  };
}

function situations(): Situation[] {
  const all: Situation[] = [];
  for (const width of widths)
    for (const depth of depths) {
      for (const rate of Object.keys(matchRates) as Rate[]) {
        const placements: Placement[] = rate === 'none' ? ['none'] : ['same-level'];
        if (rate !== 'none' && depth > 1) {
          placements.push('bottom');
          if (Math.round((width * matchRates[rate]) / 100) > 1) placements.push('spread');
        }
        for (const placement of placements) {
          all.push({ width, depth, rate, placement, workload: 'edit-all' });
          if (rate !== 'none') all.push({ width, depth, rate, placement, workload: 'edit-few' });
        }
      }
      all.push({ width, depth, rate: 'all', placement: 'same-level', workload: 'unchanged' });
      all.push({ width, depth, rate: 'all', placement: 'same-level', workload: 'reorder' });
    }
  return all;
}

export function matrixFixtures(): Fixture[] {
  const trees = situations().flatMap((s) =>
    keys.flatMap((key) =>
      attributes.flatMap((attrs) => inputs.map((input) => treeFixture(s, key, attrs, input))),
    ),
  );
  const roots = (['unchanged', 'edit-all'] as const).flatMap((workload) =>
    attributes.flatMap((attrs) =>
      inputs.map((input) => {
        const attrsBefore =
          attrs === 'several'
            ? ' class="root" data-state="original" title="Root" aria-label="Root"'
            : '';
        const before = `<main${attrsBefore}>Original</main>`;
        const after =
          workload === 'unchanged'
            ? before
            : `<main${attrsBefore.replace('original', 'updated')}>Updated</main>`;
        return {
          name: `matrix/${workload}/d0/root/${attrs}/${input}`,
          before,
          after,
          input,
          elements: 1,
          quick: false,
          dimensions: {
            workload,
            treeDepth: 0,
            matchRate: 100,
            sharedRows: 1,
            placement: 'root',
            key: 'root',
            attributes: attrs,
            input,
          },
        };
      }),
    ),
  );
  const catalog = fixtures.flatMap((fixture) =>
    inputs.map((input) => ({
      ...fixture,
      input,
      name: `catalog/${fixture.name}/${input}`,
      dimensions: {
        ...fixture.dimensions,
        workload: `catalog/${fixture.name
          .split('/')
          .slice(0, fixture.name.startsWith('historic/') ? 2 : 1)
          .join('/')}`,
        input,
      },
    })),
  );
  return [...roots, ...trees, ...catalog];
}
