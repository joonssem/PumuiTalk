import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeInput } from '../../src/parsers/normalize.ts';

test('preserves line boundaries, price separators and Markdown link syntax', () => {
  const input = '\t상품명：\r\n[노트](https://example.test/p?id=1&amp;opt=2)\r\n\r\n１２，０００원\t１０，８００원';
  const result = normalizeInput(input);
  assert.equal(result.text, ' 상품명:\n[노트](https://example.test/p?id=1&opt=2)\n\n12,000원 10,800원');
  const link = result.text.indexOf('&');
  assert.equal(input.slice(...Object.values(result.sourceSpan(link, link + 1))), '&amp;');
  const line = result.text.indexOf('\n');
  assert.deepEqual(result.sourceSpan(line, line + 1), { start: 5, end: 7 });
});

test('maps compositions, ligatures and surrogate pairs to original ranges', () => {
  const result = normalizeInput('한ﬃ👍');
  assert.equal(result.text, '한ffi👍');
  assert.deepEqual(result.sourceSpan(0, 1), { start: 0, end: 3 });
  assert.deepEqual(result.sourceSpan(2, 3), { start: 3, end: 4 });
  assert.deepEqual(result.sourceSpan(4, 6), { start: 4, end: 6 });
  assert.deepEqual(result.sourceSpan(6, 6), { start: 6, end: 6 });
  assert.throws(() => result.sourceSpan(2, 1), RangeError);
});

test('decodes valid numeric entities once and retains invalid entities', () => {
  assert.equal(normalizeInput('&#xFF19; &#160;\t&amp;lt; &#xD800; &#1114112;').text,
    '9   &lt; &#xD800; &#1114112;');
  assert.deepEqual(normalizeInput('').sourceSpan(0, 0), { start: 0, end: 0 });
});
