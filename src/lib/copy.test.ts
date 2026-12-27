import { describe, expect, test } from 'bun:test';
import { readCopy } from './copy';

const copy = readCopy(`<!-- ## not.a.slot -->
## top.pitch
<!-- a note
## nor.this -->
Two **words**.

## get.holds
### A title
Body.

## scene
milo: May I change \`login.rs\`?
nora: Yes,
go ahead.

## empty
<!-- only a note -->`);

describe('readCopy', () => {
  test('returns the text of a slot without its notes', () => {
    expect(copy.text('top.pitch')).toBe('Two **words**.');
    expect(copy.inline('top.pitch')).toBe('Two <strong>words</strong>.');
    expect(copy.text('empty')).toBe('');
  });

  test('keeps headings inside a slot', () => {
    expect(copy.block('get.holds')).toBe('<h3>A title</h3>\n<p>Body.</p>\n');
  });

  test('reads a scene line by line', () => {
    expect(copy.scene('scene')).toEqual([
      { who: 'milo', html: 'May I change <code>login.rs</code>?' },
      { who: 'nora', html: 'Yes, go ahead.' },
    ]);
    expect(copy.scene('empty')).toEqual([]);
  });

  test('rejects missing and repeated slots', () => {
    expect(() => copy.text('not.a.slot')).toThrow('No slot');
    expect(() => readCopy('## a\n## a')).toThrow('twice');
  });
});
