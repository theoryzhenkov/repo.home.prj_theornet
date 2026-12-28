import { expect, test } from 'bun:test';
import { buildLlmsTxt } from './llms-txt';
import type { LocalPageEntry } from './site-pages';

const page = (id: string, title: string, data = {}): LocalPageEntry =>
  ({ id, html: '', body: '', segments: [], headings: [], data: { title, ...data } });

test('llms.txt sorts pages into sections and links to their Markdown', () => {
  const text = buildLlmsTxt([
    page('index', 'Home'),
    page('blog/a', 'A post'),
    page('projects/relay', 'Relay', { description: 'Lets agents\ntalk', is: [{ page: 'classes/project' }] }),
  ], new URL('https://theor.net'));
  expect(text).toContain('## Projects\n\n- [Relay](https://theor.net/projects/relay.md): Lets agents talk\n');
  expect(text).toContain('## Blog\n\n- [A post](https://theor.net/blog/a.md)\n');
  expect(text).toContain('## Optional\n\n- [Home](https://theor.net/index.md)\n');
});
