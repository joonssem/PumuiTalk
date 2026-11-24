import type { NormalizedInput } from './types.ts';

const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const namedEntities: Readonly<Record<string, string>> = {
  amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"',
};

function decodeEntity(entity: string): string {
  const name = entity.slice(1, -1);
  if (!name.startsWith('#')) return namedEntities[name] ?? entity;

  const hexadecimal = name[1].toLowerCase() === 'x';
  const codePoint = Number.parseInt(name.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
  if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
    return entity;
  }
  return String.fromCodePoint(codePoint);
}

export function normalizeInput(raw: string): NormalizedInput {
  const textParts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];

  function append(value: string, start: number, end: number) {
    const normalized = value.normalize('NFKC')
      .replace(/\r\n?/g, '\n')
      .replace(/[\t\u0020\u00a0]/g, ' ');
    textParts.push(normalized);
    for (let i = 0; i < normalized.length; i++) {
      starts.push(start);
      ends.push(end);
    }
  }

  function appendPlainText(start: number, end: number) {
    for (const { index, segment } of graphemes.segment(raw.slice(start, end))) {
      append(segment, start + index, start + index + segment.length);
    }
  }

  let cursor = 0;
  for (const match of raw.matchAll(/&(?:amp|apos|gt|lt|nbsp|quot|#[0-9]+|#[xX][\da-fA-F]+);/g)) {
    appendPlainText(cursor, match.index);
    cursor = match.index + match[0].length;
    const decoded = decodeEntity(match[0]);
    if (decoded === match[0]) {
      appendPlainText(match.index, cursor);
    } else {
      append(decoded, match.index, cursor);
    }
  }
  appendPlainText(cursor, raw.length);
  const text = textParts.join('');

  return {
    text,
    sourceSpan(start, end) {
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length) {
        throw new RangeError('정규화 입력의 범위를 벗어났습니다.');
      }
      const sourceStart = starts[start] ?? raw.length;
      return { start: sourceStart, end: end === start ? sourceStart : ends[end - 1] };
    },
  };
}
