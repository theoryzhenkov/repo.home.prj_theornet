import { marked } from 'marked';

/** One line of a scene: who, and what they say. Narration has no name. */
export interface SceneLine {
  who: string;
  html: string;
}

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
    /**
     * `who: words` lines. A line without a name continues the one before, or is
     * narration if it comes first.
     */
    scene: (name: string): SceneLine[] => {
      const lines: { who: string; words: string }[] = [];
      for (const line of text(name).split('\n').filter((line) => line.trim())) {
        const [, who, words] = line.match(/^\s*([\w-]+):\s+(.*)$/) ?? [];
        const last = lines.at(-1);
        if (who && words) lines.push({ who, words });
        else if (last) last.words += ` ${line.trim()}`;
        else lines.push({ who: '', words: line.trim() });
      }
      return lines.map(({ who, words }) => ({
        who,
        html: marked.parseInline(words, { async: false }),
      }));
    },
  };
}
