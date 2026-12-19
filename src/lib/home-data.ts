import { FAMILY_IDS, PROJECTS, type ProjectId } from '@theornet/brand';
import type { LocalPageEntry } from './site-pages';
import { slugToHref } from './slugs';

export interface HomeSection {
  id: string;
  heading: string;
  html: string;
}

export interface HomeWritingItem {
  slug: string;
  href: string;
  title: string;
  description?: string;
  maturity?: string;
  dateLabel: string;
  sortTime: number;
}

export interface HomeProjectItem {
  id: ProjectId;
  name: string;
  href: string;
  external: boolean;
  does: string;
  color: string;
  code: string;
  host: string;
}

export function formatIsoDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return '';
}

function toTimestamp(value: unknown): number {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.getTime();
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.getTime();
    }
  }
  return 0;
}

/**
 * Splits rendered HTML from the Wit `index` page into structured h2 sections,
 * stripping leading numbering prefixes ("1. Who Is?" -> "Who Is?") so the
 * homepage can set each section in its own asymmetric editorial block.
 */
export function extractIndexSections(html: string): HomeSection[] {
  const sections: HomeSection[] = [];
  const headingRe = /<h2(?:\s+id="([^"]*)")?[^>]*>([\s\S]*?)<\/h2>/gi;
  const matches = [...html.matchAll(headingRe)];

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i]!;
    const next = matches[i + 1];
    const start = (match.index ?? 0) + match[0].length;
    const end = next?.index ?? html.length;
    const rawHeading = match[2]!.replace(/<[^>]+>/g, '').trim();
    const heading = rawHeading.replace(/^\d+\.\s*/, '').trim();
    const id =
      match[1] ||
      heading
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    const bodyHtml = html.slice(start, end).trim();
    if (heading && bodyHtml) {
      sections.push({ id, heading, html: bodyHtml });
    }
  }

  return sections;
}

/**
 * Collects published writing entries (`blog/*`) sorted by most recently updated.
 */
export function selectHomeWriting(pages: readonly LocalPageEntry[], limit = 6): HomeWritingItem[] {
  return pages
    .filter((page) => page.id.startsWith('blog/'))
    .map((page) => {
      const updated = page.data.modified ?? page.data.created;
      const iso = formatIsoDate(updated);
      const maturity =
        typeof page.data.maturity === 'string' ? page.data.maturity : undefined;
      const description =
        typeof page.data.description === 'string' && page.data.description.trim()
          ? page.data.description.trim()
          : undefined;
      return {
        slug: page.id,
        href: slugToHref(page.id),
        title: page.data.title,
        description,
        maturity,
        dateLabel: iso ? `updated ${iso}` : '',
        sortTime: toTimestamp(updated),
      };
    })
    .sort((a, b) => b.sortTime - a.sortTime || a.title.localeCompare(b.title))
    .slice(0, limit);
}

/**
 * Resolves the canonical destination URL for each project in the theor.net family:
 * internal site pages use local routes when present in Wit, while standalone
 * subdomains link directly to their host.
 */
export function resolveFamilyHref(
  id: ProjectId,
  localSlugs: ReadonlySet<string>,
): { href: string; external: boolean } {
  if (id === 'theor' || id === 'home') {
    return { href: '/', external: false };
  }
  if (id === 'graph') {
    return { href: '/graph', external: false };
  }
  if (id === 'relay') {
    return { href: '/projects/relay', external: false };
  }
  const projectSlug = `projects/${id}`;
  if (localSlugs.has(projectSlug)) {
    return { href: slugToHref(projectSlug), external: false };
  }
  const host = PROJECTS[id].host;
  return { href: `https://${host}`, external: true };
}

export function buildFamilyProjects(
  localSlugs: ReadonlySet<string>,
): HomeProjectItem[] {
  return FAMILY_IDS.filter((id) => id !== 'home').map((id) => {
    const entry = PROJECTS[id];
    const { href, external } = resolveFamilyHref(id, localSlugs);
    return {
      id,
      name: entry.name,
      href,
      external,
      does: entry.does,
      color: entry.color,
      code: entry.code,
      host: entry.host,
    };
  });
}
