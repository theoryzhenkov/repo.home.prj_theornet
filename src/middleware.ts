import { defineMiddleware } from 'astro:middleware';
import { pageToMarkdown } from '@/lib/page-markdown';
import projects from '../projects.json';

const MARKDOWN = 'text/markdown; charset=utf-8';

/** /projects/relay → /projects/relay.md, and / → /index.md. */
const markdownPath = (path: string) => `${path.replace(/\/$/, '') || '/index'}.md`;

// Adding .md to a page's address gives its text as Markdown.
export const onRequest = defineMiddleware(async ({ url, site, isPrerendered, redirect }, next) => {
  if (isPrerendered) return next();
  if (!url.pathname.endsWith('.md')) {
    const response = await next();
    if (response.status === 200 && response.headers.get('content-type')?.startsWith('text/html')) {
      response.headers.append('Link', `<${markdownPath(url.pathname)}>; rel="alternate"; type="text/markdown"`);
    }
    return response;
  }

  const path = url.pathname.slice(0, -'.md'.length);
  // /relay redirects to /projects/relay, and so does its Markdown.
  if (Object.hasOwn(projects, path.slice(1))) return redirect(`/projects${path}.md`, 301);
  const pagePath = path === '/index' ? '/' : path;
  const page = await next(pagePath);
  const markdown = page.status === 200 ? await pageToMarkdown(await page.text(), new URL(pagePath, site ?? url)) : undefined;
  if (markdown === undefined) {
    return new Response('There is no such page. /llms.txt lists them.\n', { status: 404, headers: { 'Content-Type': MARKDOWN } });
  }
  return new Response(markdown, { headers: { 'Content-Type': MARKDOWN } });
});
