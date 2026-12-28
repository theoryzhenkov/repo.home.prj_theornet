import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

// Project pages live in their project's repository, in `theornet/`. Before a
// build or dev server starts, this copies them to src/projects/<id>/, at the
// commit pinned in projects.json, and adds the route /projects/<id>.
//
// PROJECT_PAGES="relay=/path/to/repo.relay" uses a local checkout instead, and
// the dev server follows its changes.

/** The folder of a project's repository that holds its page. */
export const PAGE_FOLDER = 'theornet';
const REV_FILE = '.rev';
const FETCH_TIMEOUT_MS = 30_000;

export interface Pin {
  repo: string;
  rev: string;
}

export function parsePins(json: string): Record<string, Pin> {
  const pins = JSON.parse(json) as Record<string, Pin>;
  for (const [id, { repo, rev }] of Object.entries(pins)) {
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`projects.json: bad project id "${id}"`);
    if (!/^[\w-]+\/[\w-][\w.-]*$/.test(repo)) throw new Error(`projects.json: bad repo for ${id}: "${repo}"`);
    if (!/^[0-9a-f]{40}$/.test(rev)) throw new Error(`projects.json: ${id} needs a full commit hash, not "${rev}"`);
  }
  return pins;
}

/** Reads PROJECT_PAGES: `id=path`, separated by commas. */
export function parseOverrides(value: string | undefined, ids: string[]): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const part of (value ?? '').split(',').filter(Boolean)) {
    const [, id, path] = part.match(/^([^=]+)=(.+)$/) ?? [];
    if (!id || !path) throw new Error(`PROJECT_PAGES: expected id=path, not "${part}"`);
    if (!ids.includes(id)) throw new Error(`PROJECT_PAGES: "${id}" is not in projects.json`);
    overrides[id] = resolve(path);
  }
  return overrides;
}

/** Replaces `target` with the page in the pinned commit, unless it is there already. */
async function fetchPage({ repo, rev }: Pin, target: string, projectsDir: string) {
  const revFile = join(target, REV_FILE);
  if (existsSync(revFile) && readFileSync(revFile, 'utf8') === rev) return;

  const response = await fetch(`https://codeload.github.com/${repo}/tar.gz/${rev}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${repo}@${rev}: GitHub answered ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());

  const temporary = mkdtempSync(join(projectsDir, '.fetch-'));
  try {
    const folder = `${repo.split('/')[1]}-${rev}/${PAGE_FOLDER}`;
    const tar = spawnSync('tar', ['-xzf', '-', '-C', temporary, folder], { input: archive });
    if (tar.status !== 0) throw new Error(`${repo}@${rev}: no ${PAGE_FOLDER}/ folder (${tar.stderr})`);
    const page = join(temporary, folder);
    writeFileSync(join(page, REV_FILE), rev);
    rmSync(target, { recursive: true, force: true });
    renameSync(page, target);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function copyPage(checkout: string, target: string) {
  rmSync(target, { recursive: true, force: true });
  cpSync(join(checkout, PAGE_FOLDER), target, { recursive: true });
}

export function projectPages(): AstroIntegration {
  let overrides: Record<string, string> = {};
  let projectsDir = '';

  return {
    name: 'project-pages',
    hooks: {
      'astro:config:setup': async ({ config, command, injectRoute, updateConfig, logger }) => {
        const root = fileURLToPath(config.root);
        const pins = parsePins(readFileSync(join(root, 'projects.json'), 'utf8'));
        const ids = Object.keys(pins);
        overrides = parseOverrides(process.env.PROJECT_PAGES, ids);
        projectsDir = join(root, 'src/projects');
        mkdirSync(projectsDir, { recursive: true });
        // `astro preview` serves what was built.
        if (command === 'preview') return;

        for (const [id, pin] of Object.entries(pins)) {
          const target = join(projectsDir, id);
          if (overrides[id]) {
            copyPage(overrides[id], target);
            logger.info(`${id}: from ${overrides[id]}`);
          } else {
            await fetchPage(pin, target, projectsDir);
            logger.info(`${id}: ${pin.repo}@${pin.rev.slice(0, 8)}`);
          }
          injectRoute({ pattern: `/projects/${id}`, entrypoint: join(target, 'page.astro') });
        }
        updateConfig({ redirects: Object.fromEntries(ids.map((id) => [`/${id}`, `/projects/${id}`])) });
      },

      'astro:server:setup': ({ server, logger }) => {
        for (const [id, checkout] of Object.entries(overrides)) {
          const source = join(checkout, PAGE_FOLDER);
          const watcher = watch(source, { recursive: true }, (_event, file) => {
            if (!file) return;
            const [from, to] = [join(source, file), join(projectsDir, id, file)];
            try {
              if (existsSync(from)) cpSync(from, to, { recursive: true });
              else rmSync(to, { recursive: true, force: true });
            } catch (error) {
              logger.error(`${id}: could not copy ${file}: ${error}`);
            }
          });
          server.httpServer?.on('close', () => watcher.close());
        }
      },
    },
  };
}
