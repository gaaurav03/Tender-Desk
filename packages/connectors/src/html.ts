/**
 * A small HTML reader for the connectors: parse a page, find elements by CSS selector, read text and attributes.
 *
 * It replaces cheerio, which pins old versions of parse5, htmlparser2, domutils and css-select with known
 * denial-of-service issues (S-11). The parts are the same ones cheerio uses, at their fixed versions:
 * parse5 reads HTML the way a browser does (it adds the missing <tbody>, closes unclosed tags), the
 * htmlparser2 tree adapter gives domhandler nodes, and css-select runs the selectors. The interface follows
 * cheerio's, so connector code reads the same: `const $ = loadHtml(html); $('tr').each((i, el) => ...)`.
 */
import { selectAll } from 'css-select';
import type { AnyNode, Element } from 'domhandler';
import { getAttributeValue, textContent } from 'domutils';
import { parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';

export class Selection {
  constructor(private readonly nodes: readonly Element[]) {}

  get length() {
    return this.nodes.length;
  }

  /** Elements inside these ones that match the selector, in document order, each once. */
  find(selector: string) {
    const found = new Set<Element>();
    for (const node of this.nodes) for (const el of selectAll<AnyNode, Element>(selector, node.children)) found.add(el);
    return new Selection([...found]);
  }

  first() {
    return new Selection(this.nodes.slice(0, 1));
  }

  /** The text of every element, joined, as a browser's textContent gives it. */
  text() {
    return textContent([...this.nodes]);
  }

  /** The attribute of the first element, or undefined when there is no element or no such attribute. */
  attr(name: string) {
    const first = this.nodes[0];
    return first ? getAttributeValue(first, name) : undefined;
  }

  /** Calls `fn` for each element; returning false stops early. */
  each(fn: (index: number, el: Element) => unknown) {
    for (let i = 0; i < this.nodes.length; i++) if (fn(i, this.nodes[i]!) === false) break;
    return this;
  }

  filter(fn: (index: number, el: Element) => boolean) {
    return new Selection(this.nodes.filter((el, i) => fn(i, el)));
  }

  map<T>(fn: (index: number, el: Element) => T): T[] {
    return this.nodes.map((el, i) => fn(i, el));
  }
}

export type Query = (target: string | Element) => Selection;

/** Parses a page. The returned function finds by selector in the whole page, or wraps an element already found. */
export function loadHtml(html: string): Query {
  const doc = parse(html, { treeAdapter: adapter });
  return (target) =>
    typeof target === 'string'
      ? new Selection(selectAll<AnyNode, Element>(target, doc.children))
      : new Selection([target]);
}
