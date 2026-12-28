import { describe, expect, test } from 'bun:test';
import {
  buildFamilyProjects,
  extractIndexSections,
  formatIsoDate,
  resolveFamilyHref,
  selectHomeWriting,
} from './home-data';
import type { LocalPageEntry } from './site-pages';

function makePage(
  id: string,
  title: string,
  extra: Record<string, unknown> = {},
): LocalPageEntry {
  return {
    id,
    html: '',
    body: '',
    segments: [],
    headings: [],
    data: { title, ...extra },
  };
}

describe('home-data', () => {
  test('extractIndexSections splits h2 blocks and strips numeric prefixes', () => {
    const html = `
      <p>Hello! I'm Theo.</p>
      <h2 id="1-who-is">1. Who Is?</h2>
      <p>Bio intro</p>
      <ul><li>One</li></ul>
      <h2 id="2-what">2. What?</h2>
      <p>POSSE note</p>
    `;
    const sections = extractIndexSections(html);
    expect(sections).toHaveLength(2);
    expect(sections[0]).toEqual({
      id: '1-who-is',
      heading: 'Who Is?',
      html: '<p>Bio intro</p>\n      <ul><li>One</li></ul>',
    });
    expect(sections[1]).toEqual({
      id: '2-what',
      heading: 'What?',
      html: '<p>POSSE note</p>',
    });
  });

  test('selectHomeWriting filters blog posts and sorts newest first', () => {
    const pages = [
      makePage('index', 'Home', { modified: new Date('2026-06-22') }),
      makePage('blog/older', 'Older Post', {
        modified: new Date('2026-06-20'),
        description: 'Older note',
        maturity: 'rough',
      }),
      makePage('blog/newer', 'Newer Post', {
        modified: new Date('2026-06-25'),
      }),
      makePage('projects/posthaste', 'Posthaste', {
        modified: new Date('2026-06-28'),
      }),
    ];

    const writing = selectHomeWriting(pages);
    expect(writing.map((w) => w.slug)).toEqual(['blog/newer', 'blog/older']);
    expect(writing[0]?.href).toBe('/blog/newer/');
    expect(writing[0]?.dateLabel).toBe('updated 2026-06-25');
    expect(writing[1]?.description).toBe('Older note');
    expect(writing[1]?.maturity).toBe('rough');
  });

  test('resolveFamilyHref prefers local project routes and falls back to subdomains', () => {
    const slugs = new Set(['projects/posthaste', 'projects/relay', 'projects/special']);
    expect(resolveFamilyHref('home', slugs)).toEqual({ href: '/', external: false });
    expect(resolveFamilyHref('graph', slugs)).toEqual({ href: '/graph', external: false });
    expect(resolveFamilyHref('relay', slugs)).toEqual({ href: '/projects/relay/', external: false });
    expect(resolveFamilyHref('posthaste', slugs)).toEqual({
      href: '/projects/posthaste/',
      external: false,
    });
    expect(resolveFamilyHref('schedule', slugs)).toEqual({
      href: 'https://schedule.theor.net',
      external: true,
    });
  });

  test('buildFamilyProjects returns non-home family projects with canonical metadata', () => {
    const items = buildFamilyProjects(new Set(['projects/posthaste', 'projects/blank']));
    expect(items.some((item) => item.id === 'posthaste')).toBe(true);
    expect(items.some((item) => item.id === 'home')).toBe(false);
    expect(items.find((item) => item.id === 'schedule')?.color).toBe('#1d6a35');
    expect(items.find((item) => item.id === 'relay')?.color).toBe('#c41e68');
  });

  test('formatIsoDate handles Date objects and ISO strings safely', () => {
    expect(formatIsoDate(new Date('2026-06-22T00:00:00.000Z'))).toBe('2026-06-22');
    expect(formatIsoDate('2026-06-25T12:00:00.000Z')).toBe('2026-06-25');
    expect(formatIsoDate(undefined)).toBe('');
  });
});
