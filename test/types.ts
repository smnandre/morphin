import { morph, type MorphOptions, type MorphInput } from '@smnandre/morphin';
const root = document.createElement('main');
const input: MorphInput = '<main><p>Updated</p></main>';
const options: MorphOptions = {
  key: 'data-key',
  contentOnly: false,
  keepFocus: true,
  keepValue: (element) => element === document.activeElement,
  skip: '[data-client-owned]',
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
// @ts-expect-error skipped regions are opaque; re-entry selectors are not part of the API.
morph(root, input, { islands: '[data-live]' });
// @ts-expect-error only MorphInput and MorphOptions are public types.
import type { MorphWarning } from '@smnandre/morphin';
