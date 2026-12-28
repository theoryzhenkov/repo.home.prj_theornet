import { marked } from 'marked';

/** Renders the slots of a page's copy file, whose text is Markdown. */
export function readCopy(slots: Record<string, string>) {
  const text = (name: string): string => {
    const value = slots[name];
    if (value === undefined) throw new Error(`No slot "${name}"`);
    return value.trim();
  };

  return {
    text,
    inline: (name: string) => marked.parseInline(text(name), { async: false }),
    block: (name: string) => marked.parse(text(name), { async: false }),
  };
}
