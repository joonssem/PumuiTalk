import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCart } from '../../src/parsers/index.ts';

const context = { importBatchId: 'synthetic', importedAt: '2026-01-01T00:00:00Z' };

// 아래 네 장바구니는 합성 입력이며 실제 원본이 아니다.
for (const { shop, name, raw } of [
  {
    shop: 'gmarket', name: '합성 연필',
    raw: '[합성상사 이동](https://minishop.gmarket.co.kr/example)\n상품명 합성 연필\n상품수량 1개\n1,000원',
  },
  {
    shop: 'iscreammall', name: '합성 가위',
    raw: '[합성 가위](https://www.iscreammall.co.kr/goods/view/123)\n옵션: 기본 / 1개\n상품금액 2,000원',
  },
  {
    shop: 'elevenst', name: '합성 공책',
    raw: 'https://www.11st.co.kr/\n상품 삭제\n합성 공책\n1\n쿠폰변경\n판매가 3,000원',
  },
  {
    shop: 'yes24', name: '합성 책 세트',
    raw: '[합성 책 세트](https://www.yes24.com/Product/Goods/123)\n판매가 4,000원\n수량감소수량증가 1\n변경 4,000원',
  },
]) {
  test(`합성 ${shop} 장바구니를 자동 판별하여 해당 상품을 반환한다`, () => {
    const result = analyzeCart(raw, context);
    assert.equal(result.detection.status, 'detected');
    assert.equal(result.detection.shop, shop);
    assert.equal(result.shop, shop);
    assert.ok(result.parsed);
    assert.equal(result.parsed.items.length, 1);
    assert.equal(result.parsed.items[0].shop, shop);
    assert.equal(result.parsed.items[0].productName, name);
    assert.equal(result.parsed.items[0].quantity, 1);
  });
}

test('chooses the detected parser and preserves its result', () => {
  const result = analyzeCart('https://www.gmarket.co.kr/', context);
  assert.equal(result.detection.shop, 'gmarket');
  assert.equal(result.shop, 'gmarket');
  assert.ok(result.parsed.warnings.some(warning => warning.code === 'boundary'));
});

test('allows manual choice for uncertain data', () => {
  const result = analyzeCart('일부 복사', context, 'yes24');
  assert.equal(result.shop, 'yes24');
  assert.ok(result.parsed);
});

test('requires a choice when uncertain and blocks mixed input even with a manual choice', () => {
  assert.equal(analyzeCart('일부 복사', context).parsed, null);
  const mixed = analyzeCart(
    'https://www.gmarket.co.kr/\n구매할 상품 상세 정보\n상품수량\nhttps://www.11st.co.kr/\n쿠폰변경\n스토어 주문합계',
    context,
    'gmarket',
  );
  assert.equal(mixed.detection.status, 'mixed');
  assert.equal(mixed.parsed, null);
});
