import { marked } from 'marked';

/** One step of a story: who told whom, what happened, and the feature it shows. */
export interface StoryEvent {
  from: string;
  to: string;
  feature: string;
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
     * Lines such as `Pi -> relay [holds]: words`, where the feature is optional.
     * A line without an arrow continues the one before.
     */
    events: (name: string): StoryEvent[] => {
      const events: (Omit<StoryEvent, 'html'> & { words: string })[] = [];
      for (const line of text(name).split('\n').filter((line) => line.trim())) {
        const match = line.match(/^\s*([^:]+?)\s*(?:->|→)\s*([^:[]+?)\s*(?:\[([^\]]*)\])?\s*:(.*)$/);
        const last = events.at(-1);
        if (match) {
          const [, from = '', to = '', feature = '', words = ''] = match;
          events.push({ from, to, feature, words: words.trim() });
        } else if (last) last.words = `${last.words} ${line.trim()}`.trim();
        else events.push({ from: '', to: '', feature: '', words: line.trim() });
      }
      return events.map(({ words, ...event }) => ({
        ...event,
        html: marked.parseInline(words, { async: false }),
      }));
    },
  };
}
