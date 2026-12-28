import type { APIRoute } from 'astro';
import { buildLlmsTxt } from '@/lib/llms-txt';
import { getLocalPages } from '@/lib/site-pages';

export const GET: APIRoute = async ({ site, url }) =>
  new Response(buildLlmsTxt(await getLocalPages(), site ?? url), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
