import type { LocalPageEntry } from './site-pages';

const isA = (page: LocalPageEntry, kind: string) =>
  Array.isArray(page.data.is) && page.data.is.some((target) => target?.page === kind);

/** The pages of the site for agents, in the llms.txt format (https://llmstxt.org). */
export function buildLlmsTxt(pages: LocalPageEntry[], site: URL): string {
  const list = (title: string, entries: LocalPageEntry[]) => {
    if (!entries.length) return [];
    const lines = [...entries]
      .sort((a, b) => a.data.title.localeCompare(b.data.title))
      .map(({ id, data }) => {
        const description = typeof data.description === 'string' ? data.description.replace(/\s+/g, ' ').trim() : '';
        return `- [${data.title}](${new URL(`${id}.md`, site).href})${description && `: ${description}`}`;
      });
    return [`## ${title}`, '', ...lines, ''];
  };

  const projects = pages.filter((page) => isA(page, 'classes/project'));
  const posts = pages.filter((page) => page.id.startsWith('blog/'));
  const listed = new Set([...projects, ...posts]);
  return [
    `# ${site.host}`,
    '',
    '> The website of Theo Ryzhenkov: projects, writing and notes.',
    '',
    'Adding `.md` to the address of a page gives its text as Markdown.',
    '',
    ...list('Projects', projects),
    ...list('Blog', posts),
    // The format's name for what an agent can skip.
    ...list('Optional', pages.filter((page) => !listed.has(page))),
  ].join('\n');
}
