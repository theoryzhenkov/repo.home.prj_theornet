import { describe, expect, test } from 'bun:test';
import { readCopy } from './copy';

const copy = readCopy({
  pitch: ' Two **words**.\n',
  body: 'One.\n\nTwo.',
  empty: '',
});

describe('readCopy', () => {
  test('renders Markdown', () => {
    expect(copy.text('pitch')).toBe('Two **words**.');
    expect(copy.inline('pitch')).toBe('Two <strong>words</strong>.');
    expect(copy.block('body')).toBe('<p>One.</p>\n<p>Two.</p>\n');
    expect(copy.inline('empty')).toBe('');
  });

  test('rejects a slot that does not exist', () => {
    expect(() => copy.text('pich')).toThrow('No slot');
  });
});
