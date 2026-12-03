// 합성 값만 사용한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { appendPastedHtml, linkSummaryText } from './item-link-state.ts';

test('같은 입력칸에 여러 번 붙여넣은 서식을 이어 두고 한도를 넘으면 더 붙이지 않는다', () => {
  assert.equal(appendPastedHtml('', '<a>1</a>'), '<a>1</a>');
  assert.equal(appendPastedHtml('<a>1</a>', '<a>2</a>'), '<a>1</a>\n<a>2</a>');
  assert.equal(appendPastedHtml('<a>1</a>', ''), '<a>1</a>');
  const big = 'x'.repeat(2_000_000);
  assert.equal(appendPastedHtml(big, '<a>2</a>'), big);
});

test('상품 링크 연결 결과를 품목 수와 함께 알린다', () => {
  assert.equal(linkSummaryText({ linked: 3, total: 3 }), '상품 링크 3/3개 연결');
  assert.equal(linkSummaryText({ linked: 1, total: 3 }), '상품 링크 1/3개 연결 · 나머지는 담당자가 상품명으로 찾아야 합니다');
  assert.equal(linkSummaryText({ linked: 0, total: 2 }), '상품 링크를 찾지 못했습니다 · 담당자가 상품명으로 찾아야 합니다');
  assert.equal(linkSummaryText({ linked: 0, total: 0 }), '');
});
