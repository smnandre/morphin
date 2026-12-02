// A form's named controls shadow its DOM members: form.id can be <input name="id">, form.childNodes
// can be <input name="childNodes">. dom(node) returns a view of a form whose members come from its
// prototype chain, called with the form as receiver, so clobbering cannot leak in. Other nodes are
// returned as they are. The view is kept on the form under a symbol, which named controls cannot
// shadow. Its target holds the form and the methods bound to it.
const VIEW = Symbol();
const NODE = Symbol();
const access = {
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
export function dom(node) {
  if (node?.[Symbol.toStringTag] !== 'HTMLFormElement') {
    return node;
  }
  return (
    node[VIEW] ||
    Object.defineProperty(node, VIEW, {
      value: new Proxy({ __proto__: null, [NODE]: node }, access),
    })[VIEW]
  );
}
