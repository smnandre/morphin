// The DOM members the engine reads through dom(). A node is only read through members of its own type:
// callers check nodeType, localName or namespaceURI first.
export type View = Element &
  CharacterData &
  HTMLInputElement &
  Omit<HTMLSelectElement, 'type'> &
  HTMLOptionElement &
  HTMLTemplateElement & {
    moveBefore?: (node: Node, child: Node | null) => void;
  };

// A form's named controls shadow its DOM members: form.id can be <input name="id">, form.childNodes
// can be <input name="childNodes">. dom(node) returns a view of a form whose members come from its
// prototype chain, called with the form as receiver, so clobbering cannot leak in. Other nodes are
// returned as they are. The view is kept on the form under a symbol, which named controls cannot
// shadow. Its target holds the form and the methods bound to it.
const VIEW = Symbol();
const NODE = Symbol();

interface Target {
  [NODE]: HTMLFormElement;
  [key: PropertyKey]: unknown;
}

const access: ProxyHandler<Target> = {
  get(target, key) {
    const form = target[NODE];
    const value = target[key] ?? Reflect.get(Object.getPrototypeOf(form), key, form);
    return typeof value !== 'function' || target[key] ? value : (target[key] = value.bind(form));
  },
  set(target, key, value) {
    const form = target[NODE];
    return Reflect.set(Object.getPrototypeOf(form), key, value, form);
  },
};

export function dom(node: Document): Document;
export function dom(node: Node): View;
export function dom(node: Node | null | undefined): View | null | undefined;
export function dom(node: Node | null | undefined): View | Document | null | undefined {
  const form = node as (Node & { [Symbol.toStringTag]?: string; [VIEW]?: View }) | null | undefined;
  if (form?.[Symbol.toStringTag] !== 'HTMLFormElement') {
    return node as View | null | undefined;
  }
  return (
    form[VIEW] ||
    (Object.defineProperty(form, VIEW, {
      value: new Proxy({ __proto__: null, [NODE]: form } as unknown as Target, access),
    })[VIEW] as View)
  );
}
