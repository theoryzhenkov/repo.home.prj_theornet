import { describe, expect, test } from 'bun:test';
import { readCopy } from './copy';

const copy = readCopy({
  pitch: ' Two **words**.\n',
  body: 'One.\n\nTwo.',
  story: 'Claude Code -> relay [holds]: Takes `db:.*`: a load\ntest.\n\nrelay → Pi:',
  empty: '',
});

describe('readCopy', () => {
  test('renders Markdown', () => {
    expect(copy.text('pitch')).toBe('Two **words**.');
    expect(copy.inline('pitch')).toBe('Two <strong>words</strong>.');
    expect(copy.block('body')).toBe('<p>One.</p>\n<p>Two.</p>\n');
    expect(copy.inline('empty')).toBe('');
  });

  test('reads a story event by event', () => {
    expect(copy.events('story')).toEqual([
      { from: 'Claude Code', to: 'relay', feature: 'holds', html: 'Takes <code>db:.*</code>: a load test.' },
      { from: 'relay', to: 'Pi', feature: '', html: '' },
    ]);
    expect(copy.events('pitch')).toEqual([
      { from: '', to: '', feature: '', html: 'Two <strong>words</strong>.' },
    ]);
    expect(copy.events('empty')).toEqual([]);
  });

  test('rejects a slot that does not exist', () => {
    expect(() => copy.text('pich')).toThrow('No slot');
  });
});
