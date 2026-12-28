import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseOverrides, parsePins } from './project-pages';

const rev = 'a'.repeat(40);
const pins = (id: string, repo: string, pinned: string) => JSON.stringify({ [id]: { repo, rev: pinned } });

describe('project pages', () => {
  test('projects.json is valid', () => {
    expect(Object.keys(parsePins(readFileSync('projects.json', 'utf8')))).toContain('relay');
  });

  test('pins need a plain id, a GitHub repository and a full commit hash', () => {
    expect(parsePins(pins('relay', 'theoryzhenkov/repo.relay', rev))).toEqual({
      relay: { repo: 'theoryzhenkov/repo.relay', rev },
    });
    expect(() => parsePins(pins('../x', 'a/b', rev))).toThrow('bad project id');
    expect(() => parsePins(pins('relay', 'a/../b', rev))).toThrow('bad repo');
    expect(() => parsePins(pins('relay', 'a/b', 'main'))).toThrow('full commit hash');
  });

  test('PROJECT_PAGES names known projects and their checkouts', () => {
    expect(parseOverrides(undefined, ['relay'])).toEqual({});
    expect(parseOverrides('relay=/a,cue=/b', ['relay', 'cue'])).toEqual({ relay: '/a', cue: '/b' });
    expect(() => parseOverrides('/a', ['relay'])).toThrow('expected id=path');
    expect(() => parseOverrides('nope=/a', ['relay'])).toThrow('not in projects.json');
  });
});
