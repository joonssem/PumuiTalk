// 품의 기안문 본문을 만든다. 금액은 '금396,000원(금삼십구만육천원)'처럼 숫자와 한글을 함께 쓰고,
// 목적 뒤 조사는 끝 글자의 받침으로 고른다. 입력은 확인이 끝난 에듀파인 품목내역 결과다.
import type { EdufineItemsResult } from './edufine-items.ts';

const DIGITS = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const SMALL_UNITS = ['', '십', '백', '천'];
const BIG_UNITS = ['', '만', '억', '조', '경'];

/** 0 이상의 안전한 정수를 한글 수로 쓴다. 자리마다 '일'을 붙인다(예: 113,560 → 일십일만삼천오백육십). */
export function koreanAmount(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('금액은 0 이상의 안전한 정수여야 합니다.');
  if (value === 0) return '영';
  let text = '';
  let rest = value;
  for (let big = 0; rest > 0; big++, rest = Math.floor(rest / 10000)) {
    const chunk = rest % 10000;
    if (chunk === 0) continue;
    let part = '';
    for (let small = 3; small >= 0; small--) {
      const digit = Math.floor(chunk / 10 ** small) % 10;
      if (digit !== 0) part += DIGITS[digit] + SMALL_UNITS[small];
    }
    text = part + BIG_UNITS[big] + text;
  }
  return text;
}

export function formalAmount(value: number): string {
  return `금${value.toLocaleString('ko-KR')}원(금${koreanAmount(value)}원)`;
}

// 숫자로 끝나면 읽는 소리의 받침으로 고른다: 0(영)·1(일)·3(삼)·6(육)·7(칠)·8(팔)은 받침이 있다.
const DIGIT_FINAL = '013678';

/** 끝 글자에 맞춰 '을' 또는 '를'을 붙인다. 판단할 수 없으면 '을(를)'을 붙인다. */
export function withObjectParticle(word: string): string {
  const text = word.trim();
  const last = text.at(-1) ?? '';
  const code = last.charCodeAt(0);
  let hasFinal: boolean | null = null;
  if (code >= 0xac00 && code <= 0xd7a3) hasFinal = (code - 0xac00) % 28 !== 0;
  else if (/\d/.test(last)) hasFinal = DIGIT_FINAL.includes(last);
  if (hasFinal === null) return `${text}을(를)`;
  return `${text}${hasFinal ? '을' : '를'}`;
}

/** 확인이 끝난 품목내역으로 기안문 본문을 만든다. 세부내역은 품목내역 붙임으로 둔다. */
export function buildDraftText(items: Extract<EdufineItemsResult, { ok: true }>): string {
  const goods = items.rows.filter((row) => row.kind === 'item');
  const first = goods[0]?.content ?? '';
  const summary = goods.length > 1 ? `${first} 외 ${goods.length - 1}종` : first;
  const purpose = items.purposes.length > 0 ? items.purposes.join(' 및 ') : '교육활동 운영';
  return [
    `1. ${withObjectParticle(purpose)} 위하여 다음과 같이 물품을 구입하고자 합니다.`,
    `  가. 품    명: ${summary}`,
    `  나. 소요예산: ${formalAmount(items.total)}`,
    `  다. 구 입 처: ${items.shops.length > 0 ? items.shops.join(', ') : '인터넷 쇼핑몰'}`,
    '  라. 세부내역: 붙임 참조',
    '',
    '붙임  물품 구입 내역 1부.  끝.',
  ].join('\n');
}
