import { Idiomorph } from 'idiomorph';
import morphdomPackage from 'morphdom';
import { morph } from '../dist/morphin.js';
import type { Fixture } from './bench-cases.ts';

export type InputMode = 'html' | 'dom';
type Target = string | Element;
type Adapter = (root: Element, target: Target, fixture: Fixture) => void;

// NodeNext treats morphdom's CommonJS declaration as a namespace. esbuild uses its ESM default.
const morphdom = morphdomPackage as unknown as typeof import('morphdom').default;
const dataKey = (node: Node) =>
  node instanceof Element ? (node.getAttribute('data-key') ?? undefined) : undefined;
const morphdomKey = { getNodeKey: dataKey };
const morphdomActive = {
  onBeforeElUpdated(current: HTMLElement, incoming: HTMLElement) {
    if (current === document.activeElement) {
      if (current instanceof HTMLInputElement && incoming instanceof HTMLInputElement)
        incoming.value = current.value;
      if (current instanceof HTMLTextAreaElement && incoming instanceof HTMLTextAreaElement)
        incoming.value = current.value;
    }
    return true;
  },
};

const adapters = {
  morphin(root, target, fixture) {
    const consumeInput = typeof target !== 'string';
    if (fixture.form) {
      const active = document.activeElement;
      morph(root, target, {
        keepValue: (element) => element === active,
        consumeInput,
      });
    } else {
      morph(
        root,
        target,
        fixture.key || consumeInput ? { key: fixture.key, consumeInput } : undefined,
      );
    }
  },
  morphdom(root, target, fixture) {
    morphdom(root, target, fixture.form ? morphdomActive : fixture.key ? morphdomKey : undefined);
  },
  idiomorph(root, target, fixture) {
    Idiomorph.morph(root, target, fixture.form ? { ignoreActiveValue: true } : undefined);
  },
} satisfies Record<string, Adapter>;

export interface BenchmarkConfig {
  fixtures: Fixture[];
  input: InputMode;
  full: boolean;
  shots?: number;
  batchSizes?: Record<string, number>;
}

export interface Result {
  fixture: string;
  library: keyof typeof adapters;
  samples: number[];
  operationsPerSample: number;
  status: 'pass' | 'failed' | 'unsupported';
  problem?: string;
  htmlChecks?: { actual: string; expected: string }[];
  positionalChecks?: { candidates: number; retained: number }[];
}

const libraries = Object.keys(adapters) as Result['library'][];
const parser = document.createElement('template');

function parse(html: string): Element {
  parser.innerHTML = html;
  const element = parser.content.firstElementChild!;
  element.remove();
  return element;
}

function byKey(root: Element, attribute: 'id' | 'data-key'): Map<string, Element> {
  return new Map(
    Array.from(root.querySelectorAll(`[${attribute}]`), (node) => [
      node.getAttribute(attribute)!,
      node,
    ]),
  );
}

function requireCheck(condition: boolean, problem: string) {
  if (!condition) throw Error(problem);
}

function controlValues(root: Element) {
  return Array.from(
    root.querySelectorAll('input, textarea, select, button, fieldset'),
    (control) => {
      const disabled = control.matches(':disabled');
      if (control instanceof HTMLInputElement) return [disabled, control.value, control.checked];
      if (control instanceof HTMLSelectElement) {
        return [
          disabled,
          control.selectedIndex,
          ...Array.from(control.selectedOptions, (option) => option.value),
        ];
      }
      if (control instanceof HTMLTextAreaElement)
        return [disabled, control.value, control.defaultValue];
      return [disabled];
    },
  );
}

function normalizedInnerHTML(root: Element) {
  const clone = root.cloneNode(true) as Element;
  for (const element of clone.querySelectorAll('*')) {
    const attributes = Array.from(element.attributes);
    const sorted = [...attributes].sort((a, b) =>
      a.name < b.name ? -1 : a.name === b.name ? 0 : 1,
    );
    if (attributes.every((attribute, index) => attribute === sorted[index])) continue;
    for (const attribute of attributes) element.removeAttributeNode(attribute);
    for (const attribute of sorted) element.setAttributeNodeNS(attribute);
  }
  return clone.innerHTML;
}

function prepare(host: Element, fixture: Fixture, mode: InputMode, index: number, verify: boolean) {
  // All batch copies are connected concurrently and must have distinct document IDs.
  const instance = String(index);
  const root = parse(fixture.before.replaceAll('INSTANCE', instance));
  const updates = (
    fixture.next === undefined ? [fixture.after] : [fixture.after, fixture.next]
  ).map((markup) => {
    const html = markup.replaceAll('INSTANCE', instance);
    return { html, target: mode === 'dom' ? parse(html) : html };
  });
  host.append(root);

  const input = fixture.form
    ? root.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!
    : undefined;
  const activeValue = fixture.activeValue ?? 'draft value';
  const original = verify && fixture.identity ? [...root.querySelectorAll('*')] : [];
  const positional =
    verify && fixture.positionalMatches
      ? [...root.querySelectorAll(fixture.positionalMatches)]
      : undefined;
  const attribute = fixture.key ?? 'id';
  const retained = verify && fixture.retain ? byKey(root, attribute) : undefined;
  const descendants =
    retained && fixture.retainDescendants
      ? new Map([...retained].map(([key, element]) => [key, [...element.querySelectorAll('*')]]))
      : undefined;

  return {
    root,
    updates,
    htmlCheck(step: number) {
      return {
        actual: normalizedInnerHTML(root),
        expected: normalizedInnerHTML(parse(updates[step].html)),
      };
    },
    positionalCheck() {
      const current = [...root.querySelectorAll(fixture.positionalMatches!)];
      return {
        candidates: positional!.length,
        retained: positional!.filter((node, i) => node === current[i]).length,
      };
    },
    focus() {
      input!.value = activeValue;
      input!.focus();
      input!.setSelectionRange(2, 5);
    },
    verify(step = updates.length - 1) {
      if (!verify) return;
      const expected = parse(updates[step].html);
      requireCheck(
        root.parentNode === host && root.isEqualNode(expected),
        `DOM after update ${step + 1} differs from expected HTML`,
      );
      if (fixture.identity === 'unchanged') {
        const current = [...root.querySelectorAll('*')];
        requireCheck(
          original.every((node, i) => node === current[i]),
          'An unchanged element was replaced',
        );
      }
      if (fixture.identity === 'replaced') {
        requireCheck(
          original.every((node) => !node.isConnected),
          'An incompatible element was retained',
        );
      }
      if (retained) {
        const current = byKey(root, attribute);
        for (const key of fixture.retain!) {
          const id = `bench-${instance}-${key}`;
          const element = current.get(id);
          requireCheck(
            element !== undefined && retained.get(id) === element,
            `Node identity lost for ${key}`,
          );
          const originalChildren = descendants?.get(id);
          if (originalChildren) {
            const currentChildren = [...element!.querySelectorAll('*')];
            requireCheck(
              originalChildren.length === currentChildren.length &&
                originalChildren.every((child, index) => child === currentChildren[index]),
              `Descendant identity lost for ${key}`,
            );
          }
        }
      }
      if (input) {
        requireCheck(input.value === activeValue, 'Active field value was reset');
        requireCheck(document.activeElement === input, 'Active field lost focus');
        requireCheck(
          input.selectionStart === 2 && input.selectionEnd === 5,
          'Active field lost its selection',
        );
      }
      if (fixture.controls) {
        if (input)
          expected.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!.value =
            activeValue;
        requireCheck(
          JSON.stringify(controlValues(root)) === JSON.stringify(controlValues(expected)),
          'Live form state differs from the server state',
        );
      }
    },
  };
}

type Trial = ReturnType<typeof prepare>;

function applyUpdates(apply: Adapter, trial: Trial, fixture: Fixture) {
  for (const { target } of trial.updates) apply(trial.root, target, fixture);
}

function checkUpdates(fixture: Fixture, mode: InputMode, row: Result) {
  const host = document.body.appendChild(document.createElement('div'));
  try {
    const trial = prepare(host, fixture, mode, 0, true);
    if (fixture.form) trial.focus();
    row.htmlChecks = [];
    if (fixture.positionalMatches) row.positionalChecks = [];
    trial.updates.forEach(({ target }, step) => {
      adapters[row.library](trial.root, target, fixture);
      row.htmlChecks!.push(trial.htmlCheck(step));
      trial.verify(step);
      row.positionalChecks?.push(trial.positionalCheck());
    });
  } finally {
    host.remove();
  }
}

function batch(fixture: Fixture, input: InputMode, library: Result['library'], count: number) {
  const host = document.body.appendChild(document.createElement('div'));
  try {
    const trials = Array.from({ length: count }, (_, i) =>
      prepare(host, fixture, input, i, i === 0 || i === count - 1),
    );
    const apply = adapters[library];
    if (fixture.form) {
      // Only one input can be active. Re-focus each trial outside its timed interval.
      let elapsed = 0;
      for (const trial of trials) {
        trial.focus();
        const start = performance.now();
        applyUpdates(apply, trial, fixture);
        elapsed += performance.now() - start;
        trial.verify();
      }
      return elapsed / count;
    }
    const start = performance.now();
    for (const trial of trials) applyUpdates(apply, trial, fixture);
    const elapsed = performance.now() - start;
    trials[0].verify();
    if (count > 1) trials[count - 1].verify();
    return elapsed / count;
  } finally {
    host.remove();
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function result(fixture: Fixture, library: Result['library']): Result {
  const unsupported = fixture.key === 'data-key' && library === 'idiomorph';
  return {
    fixture: fixture.name,
    library,
    samples: [],
    operationsPerSample: 1,
    status: unsupported ? 'unsupported' : 'pass',
    ...(unsupported ? { problem: 'Idiomorph uses IDs and has no custom key option' } : {}),
  };
}

function shotBenchmark(config: BenchmarkConfig): Result[] {
  const states = config.fixtures.map((fixture) => {
    const input = fixture.input ?? config.input;
    const count =
      config.batchSizes?.[fixture.name] ??
      Math.max(1, Math.min(16, Math.floor(72 / fixture.elements)));
    const rows = libraries.map((library) => result(fixture, library));
    for (const row of rows) {
      if (row.status !== 'pass') continue;
      try {
        checkUpdates(fixture, input, row);
      } catch (error) {
        row.status = 'failed';
        row.problem = message(error);
      }
    }
    return { fixture, input, count, rows };
  });
  for (let shot = 0; shot < config.shots!; shot++) {
    for (const [index, { fixture, input, count, rows }] of states.entries()) {
      for (let offset = 0; offset < rows.length; offset++) {
        const row = rows[(index + shot + offset) % rows.length];
        if (row.status !== 'pass') continue;
        row.operationsPerSample = count;
        try {
          row.samples.push(batch(fixture, input, row.library, count));
        } catch (error) {
          row.status = 'failed';
          row.problem = message(error);
          row.samples = [];
        }
      }
    }
  }
  return states.flatMap(({ rows }) => rows);
}

export function benchmark(config: BenchmarkConfig): Result[] {
  if (config.shots) return shotBenchmark(config);
  const { fixtures, input, full, batchSizes } = config;
  const results: Result[] = [];
  for (const fixture of fixtures) {
    const rows = libraries.map((library) => result(fixture, library));
    const cap = Math.max(1, Math.min(96, Math.floor(1000 / fixture.elements)));
    const warmup = Math.min(cap, 6);
    const estimates: number[] = [];
    for (const row of rows) {
      if (row.status !== 'pass') continue;
      try {
        checkUpdates(fixture, input, row);
        batch(fixture, input, row.library, warmup);
        estimates.push(batch(fixture, input, row.library, warmup));
      } catch (error) {
        row.status = 'failed';
        row.problem = message(error);
      }
    }

    // Choose one bounded batch size per fixture for all libraries, including very fast cases.
    const minimum = fixture.elements <= 4 ? 64 : 1;
    const savedCount = batchSizes?.[fixture.name];
    if (
      savedCount !== undefined &&
      (!Number.isInteger(savedCount) || savedCount < 1 || savedCount > cap)
    ) {
      throw Error(`Invalid saved batch size for ${fixture.name}`);
    }
    const count =
      savedCount ??
      Math.min(
        cap,
        Math.max(
          fixture.form ? 24 : minimum,
          Math.ceil((full ? 6 : 2) / Math.max(0.001, ...estimates)),
        ),
      );
    const rounds = full ? 15 : 5;
    for (let round = 0; round < rounds; round++) {
      for (let offset = 0; offset < rows.length; offset++) {
        const row = rows[(round + offset) % rows.length];
        if (row.status !== 'pass') continue;
        row.operationsPerSample = count;
        try {
          row.samples.push(batch(fixture, input, row.library, count));
        } catch (error) {
          row.status = 'failed';
          row.problem = message(error);
          row.samples = [];
        }
      }
    }
    results.push(...rows);
  }
  return results;
}

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));

export async function trace({ fixtures, input: defaultInput }: BenchmarkConfig): Promise<Result[]> {
  const results: Result[] = [];
  for (const fixture of fixtures) {
    const input = fixture.input ?? defaultInput;
    for (const library of libraries) {
      const row = result(fixture, library);
      results.push(row);
      if (row.status !== 'pass') continue;
      const host = document.body.appendChild(document.createElement('div'));
      const label = `${library}: ${fixture.name}`;
      const start = `${label}: start`;
      const end = `${label}: end`;
      try {
        checkUpdates(fixture, input, row);
        const trial = prepare(host, fixture, input, 0, true);
        if (fixture.form) trial.focus();
        await nextFrame();
        await nextFrame();
        performance.mark(start);
        try {
          applyUpdates(adapters[library], trial, fixture);
        } finally {
          performance.mark(end);
          performance.measure(label, start, end);
        }
        await nextFrame();
        await nextFrame();
        trial.verify();
      } catch (error) {
        row.status = 'failed';
        row.problem = message(error);
      } finally {
        performance.clearMarks(start);
        performance.clearMarks(end);
        performance.clearMeasures(label);
        host.remove();
      }
    }
  }
  return results;
}
