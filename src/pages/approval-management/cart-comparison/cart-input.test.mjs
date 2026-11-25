import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComparisonInput } from './cart-input.ts';

const context = { importedAt: '2026-01-01T00:00:00Z', importBatchId: 'synthetic' };
const book = '[합성 도서](https://www.yes24.com/Product/Goods/123)\n수량감소수량증가 1\n변경 4,000원';

test('합성 장바구니 자동 판별과 링크가 없는 입력의 수동 판별', () => {
  const result = analyzeComparisonInput(book, undefined, context);
  assert.equal(result.status, 'ready');
  assert.equal(result.shop, 'yes24');
  assert.equal(result.cart.items.length, 1);
  const partial = '합성 도서\n수량감소수량증가 1\n변경 4,000원';
  assert.equal(analyzeComparisonInput(partial, undefined, context).status, 'uncertain');
  assert.equal(analyzeComparisonInput(partial, 'yes24', context).status, 'ready');
});

test('수동 쇼핑몰을 지정해도 혼합 장바구니를 차단한다', () => {
  const mixed = book + '\nhttps://www.11st.co.kr/\n상품 삭제\n쿠폰변경\n업체 주문합계';
  assert.equal(analyzeComparisonInput(mixed, 'yes24', context).status, 'mixed');
});
