import type { Element, ElementContent, Root } from 'hast';
import { toText } from 'hast-util-to-text';
import rehypeParse from 'rehype-parse';
import rehypeRemark from 'rehype-remark';
import remarkGfm from 'remark-gfm';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

// Turns a rendered page into Markdown, for agents. Working from the HTML means
// every page has a Markdown version without a second copy of its text.

/** Things on a page that only mean something on screen. */
const DROPPED = new Set(['script', 'style', 'svg', 'canvas', 'nav', 'template', 'dialog', 'input']);

const isDropped = ({ tagName, properties }: Element) =>
  DROPPED.has(tagName) ||
  properties.hidden != null ||
  properties.ariaHidden === 'true' ||
  // <div data-markdown="skip">, for a page to leave something out.
  properties.dataMarkdown === 'skip';

const collapse = (text: string) => text.trim().replace(/\s+/g, ' ');

function findMain(tree: Root): Element | undefined {
  let main: Element | undefined;
  visit(tree, 'element', (node) => {
    if (node.tagName !== 'main') return;
    main = node;
    return false;
  });
  return main;
}

const isElement = (node: ElementContent | undefined): node is Element => node?.type === 'element';

/** A button's text to copy, as a code block, if the page doesn't show it already. */
function copiedText(button: Element, visible: string): Element[] {
  const copied = button.properties.dataCopy;
  if (typeof copied !== 'string' || visible.includes(collapse(copied))) return [];
  const code: Element = { type: 'element', tagName: 'code', properties: {}, children: [{ type: 'text', value: copied }] };
  return [{ type: 'element', tagName: 'pre', properties: {}, children: [code] }];
}

/** Drops controls and decoration, makes links absolute, and separates what only CSS separates. */
function clean(parent: Element, pageUrl: URL, visible: string) {
  const children: ElementContent[] = [];
  for (const child of parent.children) {
    if (!isElement(child)) {
      children.push(child);
      continue;
    }
    if (isDropped(child)) continue;
    if (child.tagName === 'button') {
      const block = copiedText(child, visible);
      // A paragraph can't hold a code block.
      if (block.length && parent.tagName === 'p') parent.tagName = 'div';
      children.push(...block);
      continue;
    }
    for (const name of ['href', 'src'] as const) {
      const value = child.properties[name];
      if (typeof value === 'string' && URL.canParse(value, pageUrl)) child.properties[name] = new URL(value, pageUrl).href;
    }
    // Code keeps its exact text.
    if (child.tagName !== 'pre' && child.tagName !== 'code') clean(child, pageUrl, visible);
    if (isElement(children.at(-1))) children.push({ type: 'text', value: ' ' });
    children.push(child);
  }
  parent.children = children;
}

/** The Markdown of a page's <main>, or undefined if it has none. */
export async function pageToMarkdown(html: string, pageUrl: URL): Promise<string | undefined> {
  const main = findMain(unified().use(rehypeParse).parse(html));
  if (!main) return undefined;
  clean(main, pageUrl, collapse(toText(main)));
  const processor = unified().use(rehypeRemark).use(remarkGfm).use(remarkStringify, { bullet: '-' });
  const tree = await processor.run({ type: 'root', children: [main] } as Root);
  return processor.stringify(tree as Parameters<typeof processor.stringify>[0]);
}
