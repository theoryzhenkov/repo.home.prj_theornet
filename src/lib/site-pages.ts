import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import remarkCallout from '@r4ai/remark-callout';
import remarkTodo from './remark-todo';
import rehypeCalloutIcons from './rehype-callout-icons';
import type { PageInput } from './relations';
import { wit } from './wit';

// Site pages, served from wit (SSR + stale-while-revalidate + SSE
// invalidation) instead of the repo's content collection. Entries keep
// their original site routes via frontmatter `route`; markdown renders
// at request time with the same remark/rehype pipeline the static build
// used. Component directives become segments the route template renders
// as real Astro components.

export interface ContentSegment {
  type: 'html' | 'directive';
  html?: string;
  name?: string;
  props?: Record<string, string>;
}

export interface Heading {
  depth: number;
  slug: string;
  text: string;
}

export interface LocalPageEntry extends PageInput {
  id: string;
  html: string;
  body: string;
  data: Record<string, unknown> & { title: string };
  segments: ContentSegment[];
  headings: Heading[];
}

/** A project page's project.json, from the project's repository. */
interface ProjectInfo {
  title: string;
  description: string;
  created: string;
  modified: string;
  links: Record<string, string>;
}

const projectInfo = import.meta.glob<ProjectInfo>('/src/projects/*/project.json', {
  eager: true,
  import: 'default',
});

const RELATION_KEYS = [
  'up', 'down', 'is', 'has', 'subclass_of', 'superclass_of',
  'part_of', 'has_part', 'subject', 'subject_of', 'creator',
  'creator_of', 'related',
];

const WIKILINK_RE = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/;
const DIRECTIVE_RE = /^::([a-z][a-z0-9-]*)(\{[^}]*\})?\s*$/;

const processorPromise = createMarkdownProcessor({
  remarkPlugins: [remarkCallout, remarkTodo],
  rehypePlugins: [rehypeCalloutIcons],
  shikiConfig: { theme: 'github-light' },
});

function stripFrontmatter(text: string): string {
  const m = text.match(/^---\n[\s\S]*?\n---\n?/);
  return (m ? text.slice(m[0].length) : text).trim();
}

/** wit relation wikilinks → the site's {page, label} shape, resolved
 *  back to routes via the slug→route map. */
function convertData(
  fm: Record<string, unknown>,
  title: string,
  routeOf: (slug: string) => string,
): LocalPageEntry['data'] {
  const data: Record<string, unknown> = { ...fm, title };
  for (const key of RELATION_KEYS) {
    const value = fm[key];
    if (!Array.isArray(value)) continue;
    data[key] = value
      .map((item) => (typeof item === 'string' ? item.match(WIKILINK_RE) : null))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => ({ page: routeOf(m[1]!), ...(m[2] ? { label: m[2] } : {}) }));
  }
  for (const key of ['created', 'modified']) {
    if (typeof data[key] === 'string') data[key] = new Date(data[key] as string);
  }
  if (typeof fm['next'] === 'string') data['next'] = routeOf(fm['next'].replace(WIKILINK_RE, '$1'));
  if (typeof fm['prev'] === 'string') data['prev'] = routeOf(fm['prev'].replace(WIKILINK_RE, '$1'));
  return data as LocalPageEntry['data'];
}

/** Leaf directives split the body; markdown renders around them. */
async function toSegments(body: string): Promise<{ segments: ContentSegment[]; html: string; headings: Heading[] }> {
  const processor = await processorPromise;
  const segments: ContentSegment[] = [];
  const htmlParts: string[] = [];
  let headings: Heading[] = [];
  let buffer: string[] = [];

  const flush = async () => {
    const chunk = buffer.join('\n').trim();
    buffer = [];
    if (!chunk) return;
    const rendered = await processor.render(chunk);
    const html = String(rendered.code);
    headings = headings.concat(
      (rendered.metadata?.headings ?? []) as Heading[],
    );
    htmlParts.push(html);
    segments.push({ type: 'html', html });
  };

  for (const line of body.split('\n')) {
    const m = line.match(DIRECTIVE_RE);
    if (m) {
      await flush();
      const props: Record<string, string> = {};
      for (const attr of (m[2] ?? '').matchAll(/([a-zA-Z]+)="([^"]*)"/g)) {
        props[attr[1]!] = attr[2]!;
      }
      segments.push({ type: 'directive', name: m[1]!, props });
    } else {
      buffer.push(line);
    }
  }
  await flush();
  return { segments, html: htmlParts.join('\n'), headings };
}

async function buildPages(): Promise<LocalPageEntry[]> {
  {
    const client = wit.client;
    const docs = await client.allDocs({ include: ['body'] });
    const routeOf = (slug: string): string => {
      const doc = docs.find((d) => d.slug === slug);
      return (doc?.frontmatter['route'] as string) ?? slug;
    };
    const pages = await Promise.all(
      docs.map(async (doc) => {
        const route = (doc.frontmatter['route'] as string) ?? doc.slug;
        const body = stripFrontmatter(doc.text ?? '');
        const { segments, html, headings } = await toSegments(body);
        return {
          id: route,
          html,
          body,
          data: convertData(doc.frontmatter, doc.title, routeOf),
          segments,
          headings: headings.filter((h) => h.depth >= 2 && h.depth <= 5),
        };
      }),
    );

    // Pages that are code rather than wit documents still appear in /projects/,
    // /graph, and search. If wit also has a document for the same route, let
    // project.json win for its title, description, modified date, and links so
    // /llms.txt and listings stay in sync with the project repository.
    for (const [file, info] of Object.entries(projectInfo)) {
      const id = `projects/${file.split('/').at(-2)}`;
      const existing = pages.find((page) => page.id === id);
      if (existing) {
        existing.data.title = info.title;
        existing.data.description = info.description;
        existing.data.modified = new Date(info.modified);
        existing.data.links = info.links;
        continue;
      }
      const html = `<p>${info.description}</p>`;
      pages.push({
        id,
        html,
        body: info.description,
        data: {
          title: info.title,
          description: info.description,
          created: new Date(info.created),
          modified: new Date(info.modified),
          is: [{ page: 'classes/project' }],
          part_of: [{ page: 'projects' }],
          links: info.links,
        },
        segments: [{ type: 'html', html }],
        headings: [],
      });
    }

    return pages;
  }
}

// Eager liveness: the SSE change event starts the rebuild immediately and
// the cache swaps atomically when ready — visitors never wait on a
// rebuild, and a save reaches the site in SSE latency + one rebuild.
let pagesCache: Promise<LocalPageEntry[]> | null = null;

wit.client.subscribe(
  () => {
    const next = buildPages();
    next.then(() => {
      pagesCache = next;
    }).catch((e) => console.error('wit rebuild failed, serving stale:', e));
  },
  (e) => console.error('wit SSE feed error:', e),
);

// Fallback reconciliation: SSE is the fast path, the timer is the
// correctness path — a dropped feed degrades to ≤60s staleness, never ∞.
setInterval(() => {
  const next = buildPages();
  next.then(() => {
    pagesCache = next;
  }).catch(() => {});
}, 60_000);

export async function getLocalPages(): Promise<LocalPageEntry[]> {
  pagesCache ??= buildPages();
  return pagesCache;
}

export async function getLocalPageSlugs(): Promise<Set<string>> {
  return new Set((await getLocalPages()).map((entry) => entry.id));
}

export async function getSiteRouteEntries(): Promise<LocalPageEntry[]> {
  return getLocalPages();
}

export async function getSiteRouteEntry(slug: string): Promise<LocalPageEntry | undefined> {
  const entries = await getSiteRouteEntries();
  return entries.find((entry) => entry.id === slug);
}

export async function getAllSitePageInputs(): Promise<PageInput[]> {
  return await getLocalPages();
}
