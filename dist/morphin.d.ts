import type { MorphInput, MorphOptions } from './types.js';
export type { MorphInput, MorphKey, MorphOptions, MorphRule, MorphWarning } from './types.js';
/**
 * Morphs current toward incoming and returns the root: current, or its replacement when the root tag
 * changes. With contentOnly, morphs current's content and returns current.
 */
export declare function morph(current: Node, input: MorphInput | null, options?: MorphOptions): Node;
