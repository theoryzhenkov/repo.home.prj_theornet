import { marked } from 'marked';

/** One line of a scene: who, and what they say. */
export interface SceneLine {
  who: string;
  html: string;
}

/**
 * Reads a page's text from Markdown: each `## name` line starts a slot, and
 * HTML comments are notes to the writer.
 */
export function readCopy(source: string) {
  const slots = new Map<string, string>();
  const [, ...parts] = `\n${source.replace(/<!--[\s\S]*?-->/g, '')}`.split(/\n## +/);
  for (const part of parts) {
    const end = part.indexOf('\n');
    const name = (end < 0 ? part : part.slice(0, end)).trim();
    if (slots.has(name)) throw new Error(`Slot "${name}" appears twice`);
    slots.set(name, end < 0 ? '' : part.slice(end).trim());
  }

  const text = (name: string): string => {
    const value = slots.get(name);
    if (value === undefined) throw new Error(`No slot "${name}"`);
    return value;
  };

  return {
    text,
    inline: (name: string) => marked.parseInline(text(name), { async: false }),
    block: (name: string) => marked.parse(text(name), { async: false }),
    /** `who: words` lines. A line without a name continues the one before. */
    scene: (name: string): SceneLine[] => {
      const lines: { who: string; words: string }[] = [];
      for (const line of text(name).split('\n').filter((line) => line.trim())) {
        const [, who, words] = line.match(/^\s*([\w-]+):\s+(.*)$/) ?? [];
        const last = lines.at(-1);
        if (who && words) lines.push({ who, words });
        else if (last) last.words += ` ${line.trim()}`;
        else throw new Error(`"${name}" has to start with a name and a colon: ${line}`);
      }
      return lines.map(({ who, words }) => ({
        who,
        html: marked.parseInline(words, { async: false }),
      }));
    },
  };
}
