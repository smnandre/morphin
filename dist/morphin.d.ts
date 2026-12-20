/**
 * @author Simon André
 * @see https://github.com/smnandre
 */
type MorphKey = string | number | symbol;
export type MorphInput = Node | string | Iterable<Node>;
/** A CSS selector, or a predicate, evaluated on current elements (skip also on incoming elements while keys are indexed). */
type MorphRule = string | ((element: Element) => boolean);
interface MorphWarning {
    /** 'duplicate-key': keys found more than once are not used for identity. */
    code: 'duplicate-key';
    message: string;
    details: Record<string, unknown>;
}
export interface MorphOptions {
    /** Transfer ownership of incoming nodes: inserted subtrees may be moved out of incoming instead of cloned. Defaults to false. */
    consumeInput?: boolean;
    /** Morph only the content of current; current and its attributes stay. Live root control state is not copied from content input; textarea values follow native dirty-value behavior. Defaults to false. */
    contentOnly?: boolean;
    /** Identity of an element: a non-empty attribute name (indexed with native queries) or a function. An element with an empty value has no key. Defaults to 'id'. */
    key?: string | ((element: Element) => MorphKey | null | undefined);
    /** Preserve the element and its contents except for explicitly enabled islands. Defaults to '[data-morphin="false"]'. */
    skip?: MorphRule;
    /** Keep all attributes on matching current elements while reconciling their children. */
    skipAttributes?: MorphRule;
    /** Preserve named attributes, including their absence. Names are qualified, e.g. xlink:href. */
    keepAttributes?: readonly string[] | ((element: Element, name: string) => boolean);
    /** CSS selector for keyed descendants to update inside a skipped region. Both trees must match. Defaults to null (disabled). */
    islands?: string | null;
    /** Elements whose attributes are updated but whose content is left as it is. Their descendants are never matched elsewhere. */
    skipContent?: MorphRule;
    /** Changed elements whose content is rebuilt from the incoming content instead of compared. Equal subtrees stay as they are. */
    replaceContent?: MorphRule;
    /** Form fields that keep their live value, checkedness or selection (by option value); their other attributes are updated. A rule evaluated during the morph: capture the active element beforehand if the rule depends on focus. */
    keepValue?: boolean | ((element: Element) => boolean);
    /** Current elements kept in place when the incoming content does not contain them, such as elements added by client scripts. They are never morphed into server nodes. */
    keepMissing?: MorphRule;
    /** Keep the focus and text selection, or give them back to the element with the same id when it is replaced. Defaults to true. */
    keepFocus?: boolean;
    /** Advanced. Called once per element that will change, parents first; false leaves it and its content as they are (a keyed node inside may still match elsewhere unless the element is skipped). May modify incoming values before comparison. Key matches are reserved before hooks: preprocess incoming key/structure changes before calling morph. Unchanged elements are not reported. */
    beforeUpdate?: (current: Element, incoming: Element) => boolean | void;
    /** Called on a new node before direct insertion. Return false to veto. Moves and descendants carried in an intact subtree are excluded. */
    beforeAdd?: (incoming: Node, parent: Node) => boolean | void;
    /** Advanced. Called before directly removing an unmatched current node; false leaves it connected in place. Does not run for descendants removed with an ancestor or for explicit replaceContent removals. Unlike keepMissing, it does not exclude unkeyed nodes from matching. */
    beforeRemove?: (current: Node) => boolean | void;
    /** Receives duplicate-key warnings: duplicates in the current tree, and in incoming content when the current tree has keys. Defaults to console.warn; throw from it for a strict mode. */
    onWarning?: (warning: MorphWarning) => void;
}
/**
 * Morphs current toward incoming and returns the root: current, or its replacement when the root tag
 * changes. With contentOnly, morphs current's content and returns current.
 */
export declare function morph(current: Node, input: MorphInput | null, options?: MorphOptions): Node;
export {};
