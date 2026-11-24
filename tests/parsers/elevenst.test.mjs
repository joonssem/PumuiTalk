// 모든 입력은 합성 데이터이다. 실제 11번가 장바구니 원본으로 검증하지 않았다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectShop } from '../../src/parsers/detectShop.ts';
import { elevenstParser } from '../../src/parsers/elevenst.ts';
import { normalizeInput } from '../../src/parsers/normalize.ts';

const context = { importBatchId: 'b1', importedAt: '2026-01-01T00:00:00.000Z' };
const parse = (raw) => elevenstParser.parse(normalizeInput(raw), context);
const codes = (warnings) => warnings.map((w) => w.code);

const BUNDLE_SELLER = [
  '판매자 하늘상사',
  '상품 삭제',
  '[A4 용지 80g 5권](https://www.11st.co.kr/products/1234567)',
  'A4 용지 80g 5권',
  '옵션: 80g / 5권',
  '2',
  '쿠폰변경',
  '할인모음가 9,000원',
  '판매가 10,000원',
  '묶음배송 3,000원',
  '상품 삭제',
  '형광펜 세트',
  '형광펜 세트',
  '1',
  '쿠폰변경',
  '판매가 4,000원',
  '묶음배송 3,000원',
  '업체 주문합계 상품금액 13,000원 배송비 3,000원 주문합계 16,000원',
].join('\n');

test('reads quantity before 쿠폰변경, both price labels and drops repeated names', () => {
  const result = parse(BUNDLE_SELLER);
  assert.equal(detectShop(normalizeInput(BUNDLE_SELLER)).shop, 'elevenst');
  assert.equal(result.items.length, 2);
  const [paper, marker] = result.items;
  assert.equal(paper.seller, '하늘상사');
  assert.equal(paper.productName, 'A4 용지 80g 5권');
  assert.equal(paper.productId, '1234567');
  assert.equal(paper.option, '80g / 5권');
  assert.equal(paper.quantity, 2);
  assert.equal(marker.productName, '형광펜 세트');
  assert.equal(marker.quantity, 1);
  assert.equal(marker.displayedPayableAmount, 4000);
  assert.equal(marker.displayedOriginalAmount, null);
});

test('resolves multi-quantity amounts as line totals when the seller subtotal agrees', () => {
  const [paper] = parse(BUNDLE_SELLER).items;
  assert.equal(paper.priceSource, 'line-total');
  assert.equal(paper.displayedPayableAmount, 9000);
  assert.equal(paper.displayedOriginalAmount, 10000);
  assert.equal(paper.discountedUnitPrice, 4500);
  assert.equal(paper.discountAmount, 1000);
  assert.equal(paper.calculatedAmount, 9000);
  assert.ok(paper.priceVerified);
});

test('bundle shipping is a single group counted once and verified against the subtotal', () => {
  const result = parse(BUNDLE_SELLER);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.shippingGroups.length, 1);
  const [group] = result.shippingGroups;
  assert.deepEqual(group.itemIds, result.items.map((i) => i.id));
  assert.equal(group.displayedFee, 3000);
  assert.ok(result.items.every((i) => i.shippingGroupId === group.id && i.shippingType === 'bundle'));
  assert.equal(result.sellerSubtotals[0].selectionScope, 'all');
});

test('resolves multi-quantity amounts as unit prices when only that matches the subtotal', () => {
  const raw = [
    '판매자 단가상회', '상품 삭제', '메모지', '3', '쿠폰변경', '할인모음가 1,500원', '판매가 2,000원',
    '배송비 무료', '업체 주문합계 상품금액 4,500원 배송비 무료 주문합계 4,500원',
  ].join('\n');
  const result = parse(raw);
  const [memo] = result.items;
  assert.equal(memo.priceSource, 'unit');
  assert.equal(memo.discountedUnitPrice, 1500);
  assert.equal(memo.originalUnitPrice, 2000);
  assert.equal(memo.calculatedAmount, 4500);
  assert.equal(memo.discountAmount, 1500);
  assert.equal(memo.displayedPayableAmount, null);
  assert.equal(memo.shippingType, 'free');
  assert.equal(memo.shippingGroupId, null);
  assert.deepEqual(result.warnings, []);
});

test('warns and keeps displayed amounts when unit/total is ambiguous', () => {
  const raw = [
    '판매자 모호상회', '상품 삭제', '가위', '2', '쿠폰변경', '판매가 7,000원',
    '업체 주문합계 상품금액 99,000원 주문합계 99,000원',
  ].join('\n');
  const result = parse(raw);
  const [scissors] = result.items;
  assert.equal(scissors.priceSource, 'unknown');
  assert.equal(scissors.displayedPayableAmount, 7000);
  assert.equal(scissors.discountedUnitPrice, null);
  assert.equal(scissors.priceVerified, false);
  assert.ok(codes(scissors.warnings).includes('price'));
  assert.ok(codes(result.warnings).includes('subtotal'));
});

test('keeps products of a seller whose order total is 0 won', () => {
  const raw = [
    '판매자 영원상사', '상품 삭제', '테이프', '1', '쿠폰변경', '판매가 1,200원',
    '상품 삭제', '가위', '2', '쿠폰변경', '판매가 7,000원', '업체 주문합계 0원',
  ].join('\n');
  const result = parse(raw);
  assert.equal(result.items.length, 2);
  assert.equal(result.sellerSubtotals[0].payable, 0);
  assert.ok(codes(result.warnings).includes('subtotal'));
  assert.match(result.warnings[0].message, /0원/);
});

test('excludes advertisement rows until the next seller', () => {
  const raw = [
    '판매자 정상상사', '상품 삭제', '볼펜', '1', '쿠폰변경', '판매가 1,000원',
    '업체 주문합계 상품금액 1,000원 배송비 무료 주문합계 1,000원',
    '광고', '파워상품', '1', '판매가 1,000원',
    '판매자 다음상사', '상품 삭제', '연필', '1', '쿠폰변경', '판매가 500원',
  ].join('\n');
  const result = parse(raw);
  assert.deepEqual(result.items.map((i) => i.productName), ['볼펜', '연필']);
});

test('flags a bundle fee that differs between rows or from the seller subtotal', () => {
  const raw = [
    '판매자 불일치상사',
    '상품 삭제', '가', '1', '쿠폰변경', '판매가 1,000원', '묶음배송 3,000원',
    '상품 삭제', '나', '1', '쿠폰변경', '판매가 2,000원', '묶음배송 2,500원',
    '업체 주문합계 상품금액 3,000원 배송비 2,500원 주문합계 5,500원',
  ].join('\n');
  const result = parse(raw);
  assert.equal(result.items.length, 2);
  assert.equal(result.shippingGroups.length, 1);
  assert.equal(result.shippingGroups[0].displayedFee, 3000);
  const shipping = result.warnings.filter((w) => w.code === 'shipping');
  assert.equal(shipping.length, 2);
});

test('missing quantity is kept as null with a warning', () => {
  const result = parse('판매자 수량없음\n상품 삭제\n물품\n쿠폰변경\n판매가 1,000원');
  assert.equal(result.items[0].quantity, null);
  assert.ok(codes(result.items[0].warnings).includes('quantity'));
});

test('returns a boundary warning for unrelated text', () => {
  const result = parse('11번가 상품을 찾아주세요');
  assert.deepEqual(result.items, []);
  assert.deepEqual(codes(result.warnings), ['boundary']);
});
