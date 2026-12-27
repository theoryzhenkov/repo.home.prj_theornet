import { describe, expect, test } from 'bun:test';
import { readCopy } from './copy';

const copy = readCopy({
  pitch: ' Two **words**.\n',
  body: 'One.\n\nTwo.',
  scene: 'milo: May I change `login.rs`?\n\nnora: Yes,\ngo ahead.',
  empty: '',
});

describe('readCopy', () => {
  test('renders Markdown', () => {
    expect(copy.text('pitch')).toBe('Two **words**.');
    expect(copy.inline('pitch')).toBe('Two <strong>words</strong>.');
    expect(copy.block('body')).toBe('<p>One.</p>\n<p>Two.</p>\n');
    expect(copy.inline('empty')).toBe('');
  });

  test('reads a scene line by line', () => {
    expect(copy.scene('scene')).toEqual([
      { who: 'milo', html: 'May I change <code>login.rs</code>?' },
      { who: 'nora', html: 'Yes, go ahead.' },
    ]);
    expect(copy.scene('pitch')).toEqual([{ who: '', html: 'Two <strong>words</strong>.' }]);
    expect(copy.scene('empty')).toEqual([]);
  });

  test('rejects a slot that does not exist', () => {
    expect(() => copy.text('pich')).toThrow('No slot');
  });
});
