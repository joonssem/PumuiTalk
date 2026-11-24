// 합성 자료이며 실제 장바구니 원본으로 검증하지 않았다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInput } from '../../src/parsers/normalize.ts';
import { yes24Parser } from '../../src/parsers/yes24.ts';
const parse = (s) => yes24Parser.parse(normalizeInput(s), { importBatchId: 'b', importedAt: '2026-01-01' });
test('세트 수량과 정가, 할인 단가를 구분하고 포인트를 제외한다', () => {
  const result = parse('[과학 도구 세트](https://www.yes24.com/Product/Goods/123)\n정가 20,000원\n판매가 15,000원\n포인트 750원\n수량감소수량증가 2\n변경 30,000원');
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.equal(item.productName, '과학 도구 세트');
  assert.equal(item.quantity, 2);
  assert.equal(item.originalUnitPrice, 20000);
  assert.equal(item.discountedUnitPrice, 15000);
  assert.equal(item.displayedPayableAmount, 30000);
  assert.equal(item.shippingType, 'unknown');
  assert.equal(item.shippingFeeConfirmed, false);
});
test('수량 앵커 없는 추천 링크는 수집하지 않는다', () => {
  assert.equal(parse('[추천](https://www.yes24.com/Product/Goods/4)').items.length, 0);
});
test('나누어떨어지지 않는 변경 금액은 총액을 보존하고 경고한다', () => {
  const item = parse('[책](https://www.yes24.com/Product/Goods/5)\n수량감소수량증가 2\n변경 1,001원').items[0];
  assert.equal(item.displayedPayableAmount, 1001);
  assert.equal(item.discountedUnitPrice, null);
  assert.ok(item.warnings.some(w => w.code === 'price'));
});
test('상세 URL 없는 연속 도서와 표식 없는 세트를 구분한다', () => {
  const raw = '[도서] 별을 읽는 책\r\n정가 12,000원\r\n판매가 10,000원\r\n수량감소수량증가 2\r\n변경 20,000원\r\n실험 키트 세트\r\n판매가 5,000원\r\n수량감소수량증가 1\r\n변경 5,000원';
  const result = parse(raw);
  assert.deepEqual(result.items.map(i => [i.productName, i.quantity, i.displayedPayableAmount, i.productUrl, i.productId]), [
    ['별을 읽는 책', 2, 20000, null, null], ['실험 키트 세트', 1, 5000, null, null],
  ]);
  const evidence = result.items[1].sourceEvidence[0];
  assert.equal(raw.slice(evidence.start, evidence.end), '실험 키트 세트');
});
test('수량 뒤에서 잘린 품목은 유지하고 누락 금액을 경고한다', () => {
  const result = parse('[도서] 잘린 책\n수량감소수량증가 2');
  assert.equal(result.items[0].productName, '잘린 책');
  assert.equal(result.items[0].displayedPayableAmount, null);
  assert.ok(result.items[0].warnings.some(w => w.code === 'price'));
});
test('이름이 없거나 후보가 여러 개인 잘린 블록은 추측하지 않고 경고한다', () => {
  for (const raw of ['수량감소수량증가 2\n변경 4,000원', '첫 번째 후보\n두 번째 후보\n수량감소수량증가 1\n변경 4,000원']) {
    const result = parse(raw);
    assert.equal(result.items.length, 0);
    assert.ok(result.warnings.some(w => w.code === 'boundary' && /상품명/.test(w.message)));
  }
});

// 합성 입력. 실제 YES24 장바구니 복사본(2026-11)의 줄 구조를 재현하고 제목·금액은 바꿨다.
// '[도서] 제목' → '정가 판매가 (N% 할인) YES포인트' → 수량 숫자 줄 → '수량감소수량증가' → '변경 줄합계' → 배송 안내·버튼.
const REAL_YES24 = [
  '    ',
  '[도서] 합성 과학 교과서 ',
  '27,000원 24,300원 (10% 할인) YES포인트 270원',
  '소득공제', '1', '', '수량감소수량증가', '변경    24,300원    ',
  '내일', '(11/25, 수)', '도착예정', '', '하루배송', '주문하기', '나중에 주문', '리스트에 넣기', '삭제',
  '        ',
  '[도서] 합성 그림책 ',
  '12,000원 10,800원 (10% 할인) YES포인트 600원',
  '소득공제 청년패스', '5', '', '수량감소수량증가', '변경    54,000원    ',
  '2일 이내', '(11/26, 목)', '출고예정', '', '출고예정 안내 ', '주문하기', '나중에 주문', '리스트에 넣기', '삭제',
  '[음반] 합성 동요 모음',
  '15,000원 YES포인트 150원',
  '2', '수량감소수량증가', '변경    30,000원',
  '삭제',
].join('\n');

test('reads the real YES24 cart layout with unit prices, quantity lines and line totals', async () => {
  const { detectShop } = await import('../../src/parsers/detectShop.ts');
  const detection = detectShop(normalizeInput(REAL_YES24));
  assert.deepEqual([detection.status, detection.shop], ['detected', 'yes24']);
  const result = parse(REAL_YES24);
  assert.deepEqual(result.items.map(i => [i.productName, i.quantity, i.originalUnitPrice, i.discountedUnitPrice, i.calculatedAmount]), [
    ['합성 과학 교과서', 1, 27000, 24300, 24300],
    ['합성 그림책', 5, 12000, 10800, 54000],
    ['합성 동요 모음', 2, null, 15000, 30000],
  ]);
  assert.ok(result.items.every(i => i.seller === null && i.unit === '개'));
  assert.ok(!result.warnings.some(w => w.code === 'boundary'));
});

test('real YES24 layout warns when the line total does not match unit price times quantity', () => {
  const result = parse(['[도서] 합성 책', '10,000원 9,000원 (10% 할인)', '3', '수량감소수량증가', '변경 21,000원', '삭제'].join('\n'));
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].calculatedAmount, 21000);
  assert.ok(result.items[0].warnings.some(w => w.code === 'price'));
});
