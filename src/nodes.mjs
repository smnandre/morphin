import { dom } from './dom.mjs';

export const html = 'http://www.w3.org/1999/xhtml';
export const defaultMorphInclude = '[data-morphin="true"]';
// The default key: a non-empty id. Reading .id is about a third cheaper than getAttribute('id').
export const key = (node) => {
  node = dom(node);
  return (node?.nodeType === 1 && node.id) || null;
};
export const compatibleNodes = (rawA, rawB, a = dom(rawA), b = dom(rawB)) =>
  a.nodeType === b.nodeType && a.localName === b.localName && a.namespaceURI === b.namespaceURI;
// A template's children live in its content fragment. Pass the node's view when it is at hand.
export const content = (node, view = dom(node)) =>
  view.localName === 'template' && view.namespaceURI === html ? view.content : node;
