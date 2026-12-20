import { morph, type MorphOptions, type MorphInput } from '@smnandre/morphin';
const root = document.createElement('main');
const input: MorphInput = '<main><p>Updated</p></main>';
const options: MorphOptions = {
  key: 'data-key',
  contentOnly: false,
  keepFocus: true,
  keepValue: (element) => element === document.activeElement,
  skip: '[data-client-owned]',
  beforeAdd: (node, parent) => node !== parent,
  beforeRemove: (node) => (node.nodeType === 1 ? false : undefined),
  beforeUpdate: (current, incoming) => {
    if (current.tagName !== incoming.tagName) return false;
  },
  onWarning: (warning) => {
    console.warn(warning.code);
  },
};
const result: Node = morph(root, input, options);
morph(result, null, { contentOnly: true });
// @ts-expect-error contentOnly is boolean, not a string.
morph(root, input, { contentOnly: 'yes' });
morph(root, input, { key: (el) => el.getAttribute('data-key') });
morph(root, input, { key: (el) => el.id || undefined });
// @ts-expect-error numeric keys are unsupported.
morph(root, input, { key: () => 0 });
// @ts-expect-error symbol keys are unsupported.
morph(root, input, { key: () => Symbol() });
morph(root, input, { islands: null });
morph(root, input, { islands: '[data-live]' });
// @ts-expect-error islands must explicitly select eligible descendants.
morph(root, input, { islands: true });
// @ts-expect-error only MorphInput and MorphOptions are public types.
import type { MorphWarning } from '@smnandre/morphin';
morph(root, input, { skipAttributes: (el) => el.hasAttribute('private') });
morph(root, input, { keepAttributes: ['open'] as const });
morph(root, input, { keepAttributes: (el, name) => el.matches('dialog') && name === 'open' });
// @ts-expect-error a preservation list contains qualified attribute names
morph(root, input, { keepAttributes: [123] });
// @ts-expect-error returning a replacement node is not a supported hook result
morph(root, input, { beforeAdd: (node) => node });
