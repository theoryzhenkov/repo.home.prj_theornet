import { describe, expect, test } from 'bun:test';
import { pageToMarkdown } from './page-markdown';

const convert = (main: string) =>
  pageToMarkdown(`<nav>menu</nav><main>${main}</main>`, new URL('https://theor.net/projects/relay'));

describe('pageToMarkdown', () => {
  test('keeps the content of <main> and drops controls and decoration', async () => {
    const html = '<h1>Relay</h1><canvas></canvas><button>regrow</button><p aria-hidden="true">x</p><p data-markdown="skip">y</p><p>Text</p>';
    expect(await convert(html)).toBe('# Relay\n\nText\n');
  });

  test('makes links absolute', async () => {
    expect(await convert('<p><a href="#a">a</a> <a href="/b">b</a></p>')).toBe(
      '[a](https://theor.net/projects/relay#a) [b](https://theor.net/b)\n',
    );
  });

  test('separates neighbours that only CSS separates, but not in code', async () => {
    expect(await convert('<p><b>hold</b><span>take</span></p>')).toBe('**hold** take\n');
    expect(await convert('<pre><code><i>a</i><i>b</i></code></pre>')).toBe('```\nab\n```\n');
  });

  test('includes text to copy unless the page shows it', async () => {
    expect(await convert('<p><button data-copy="run\nthis">copy</button><a href="/b">b</a></p>')).toBe(
      '```\nrun\nthis\n```\n\n[b](https://theor.net/b)\n',
    );
    expect(await convert('<button data-copy="run">copy</button><pre>run</pre>')).toBe('```\nrun\n```\n');
  });

  test('has nothing for a page without <main>', async () => {
    expect(await pageToMarkdown('<p>x</p>', new URL('https://theor.net/'))).toBeUndefined();
  });
});
