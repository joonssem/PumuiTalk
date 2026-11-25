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

// 상품명이 업체·광고·배송 표현으로 시작해도 품목이 사라지지 않아야 한다. (자체 검토 높음 1)
test('keeps product names that start like seller, advertisement or shipping lines', () => {
  const raw = [
    '판매자 하늘', '상품 삭제', '업체용 가위', '1', '쿠폰변경', '판매가 2,000원',
    '상품 삭제', '광고 문구 볼펜', '1', '쿠폰변경', '판매가 1,000원',
    '상품 삭제', '무료배송 A4 복사용지', '1', '쿠폰변경', '판매가 500원',
    '상품 삭제', '판매자 각인 머그컵', '1', '쿠폰변경', '판매가 300원',
    '업체 주문합계 상품금액 3,800원 배송비 무료 주문합계 3,800원',
  ].join('\n');
  const result = parse(raw);
  assert.deepEqual(result.items.map((i) => [i.seller, i.productName]), [
    ['하늘', '업체용 가위'], ['하늘', '광고 문구 볼펜'], ['하늘', '무료배송 A4 복사용지'],
    ['하늘', '판매자 각인 머그컵'],
  ]);
  assert.deepEqual(result.warnings, []);
});

test('a seller label still needs a separator and a row without a name is reported', () => {
  assert.equal(parse('업체용 가위\n상품 삭제\n물품\n1\n쿠폰변경\n판매가 1,000원').items[0].seller, null);
  const result = parse('판매자 하늘\n상품 삭제\n쿠폰변경\n판매가 1,000원\n상품 삭제\n연필\n1\n쿠폰변경\n판매가 500원');
  assert.deepEqual(result.items.map((i) => i.productName), ['연필']);
  assert.deepEqual(codes(result.warnings), ['boundary']);
  assert.match(result.warnings[0].message, /상품명/);
});

// 업체 수준 묶음 배송비가 마지막 행에만 붙은 경우 연결을 확정하지 않고 알린다. (자체 검토 중간 3)
test('a bundle fee shown only after the last row is not applied to every row but is reported', () => {
  const raw = [
    '판매자 하늘',
    '상품 삭제', '가', '1', '쿠폰변경', '판매가 1,000원',
    '상품 삭제', '나', '1', '쿠폰변경', '판매가 2,000원', '묶음배송비 3,000원',
    '업체 주문합계 상품금액 3,000원 배송비 3,000원 주문합계 6,000원',
  ].join('\n');
  const result = parse(raw);
  const [first, second] = result.items;
  assert.equal(first.shippingGroupId, null);
  assert.equal(first.shippingType, 'unknown');
  assert.equal(second.shippingType, 'bundle');
  assert.equal(result.shippingGroups.length, 1);
  assert.deepEqual(result.shippingGroups[0].itemIds, [second.id]);
  assert.deepEqual(codes(result.warnings), ['shipping']);
  assert.match(result.warnings[0].message, /같은 묶음인지 확인/);
  assert.deepEqual(codes(first.warnings), ['shipping']);
});

test('bundle fee with a threshold on 11번가 keeps the displayed fee and no expected fee', () => {
  const raw = [
    '판매자 하늘',
    '상품 삭제', '가', '1', '쿠폰변경', '판매가 20,000원', '묶음배송 3,000원 (30,000원 이상 무료)',
    '상품 삭제', '나', '1', '쿠폰변경', '판매가 20,000원', '묶음배송 3,000원 (30,000원 이상 무료)',
    '업체 주문합계 상품금액 40,000원 배송비 0원 주문합계 40,000원',
  ].join('\n');
  const result = parse(raw);
  assert.equal(result.shippingGroups[0].displayedFee, 3000);
  assert.equal(result.shippingGroups[0].expectedFee, null);
  assert.deepEqual(result.warnings, []);
});

// 소계가 선택된 일부 행만 대표하는 경우. (자체 검토 중간 4)
const subsetCart = (merchandise) => [
  '판매자 부분상회',
  '상품 삭제', '가', '3', '쿠폰변경', '할인모음가 1,500원',
  '상품 삭제', '나', '1', '쿠폰변경', '판매가 2,000원',
  '상품 삭제', '다', '1', '쿠폰변경', '판매가 9,000원',
  `업체 주문합계 상품금액 ${merchandise}원 배송비 무료 주문합계 ${merchandise}원`,
].join('\n');

test('infers unit prices from a subtotal that matches only a subset including the multi-quantity row', () => {
  const result = parse(subsetCart(6500));
  const [a, b, c] = result.items;
  assert.equal(a.priceSource, 'unit');
  assert.equal(a.discountedUnitPrice, 1500);
  assert.equal(a.calculatedAmount, 4500);
  assert.equal(result.sellerSubtotals[0].selectionScope, 'subset');
  // 부분 합계는 전체 검증으로 인정하지 않고 경고한다. 품목은 모두 남기고, 합이 맞는 유일한 조합만 선택한다.
  assert.equal(result.items.length, 3);
  assert.ok(result.items.every((i) => !i.priceVerified));
  assert.deepEqual(codes(result.warnings), ['subtotal']);
  assert.match(result.warnings[0].message, /맞는 상품 2개만 선택/);
  assert.deepEqual(result.items.map((i) => i.selected), [true, true, false]);
  assert.equal(b.displayedPayableAmount, 2000);
  assert.equal(c.displayedPayableAmount, 9000);
});

test('leaves the multi-quantity row unresolved when the matching subset excludes it', () => {
  const raw = [
    '판매자 부분상회',
    '상품 삭제', '가', '2', '쿠폰변경', '판매가 1,000원',
    '상품 삭제', '나', '1', '쿠폰변경', '판매가 5,000원',
    '업체 주문합계 상품금액 5,000원 배송비 무료 주문합계 5,000원',
  ].join('\n');
  const [a, b] = parse(raw).items;
  assert.equal(a.priceSource, 'unknown');
  assert.equal(a.discountedUnitPrice, null);
  assert.equal(b.priceSource, 'line-total');
});

// 합성 입력. 개발 지시서에 확인된 장바구니 표기를 재현한다.
test('쿠폰변경 앞 수량과 줄이 나뉜 할인모음가·판매가를 읽는다', () => {
  const result = elevenstParser.parse(normalizeInput([
    '판매자 합성 상점', '상품 삭제', '합성 색연필', '1쿠폰변경',
    '할인모음가', '8,290원', '판매가', '8,370원',
  ].join('\n')), { importBatchId: 'e-format', importedAt: '2026-01-01T00:00:00Z' });
  assert.deepEqual(result.items.map(i => [i.quantity, i.discountedUnitPrice, i.originalUnitPrice]), [[1, 8290, 8370]]);
});

// 합성 입력. 실제 11번가 장바구니 복사본(2026-11)의 줄 구조를 재현하고 이름·금액은 바꿨다.
// 업체는 'OO스토어 찜하기OO' 줄로 시작하고, 상품은 '장바구니에서 상품 삭제하기'로 끝나며, 소계는 '스토어 주문합계' 블록이다.
const STORE_CART = [
  '합성문구스토어 찜하기합성문구',
  '합성 멀티탭 개별 스위치 5구 1.5m',
  '합성 멀티탭 개별 스위치 5구 1.5m',
  '합성 멀티탭 개별 스위치 5구 1.5m',
  '옵션개별형(개별스위치)/16A 5구 1.5m',
  '모레 11/26(목) 도착도착예정 도움말 툴팁열기',
  '1쿠폰변경',
  '최저가 안내',
  '30일 내 최저가30일 내 최저가 안내',
  '할인모음가', '9,170원', '판매가', '11,400원',
  '찜하기바로구매    ',
  '배송유형', '무료배송', '',
  '도움말',
  '장바구니에서 상품 삭제하기',
  '합성 연장선 3m',
  '합성 연장선 3m',
  '2쿠폰변경',
  '할인모음가', '6,000원', '판매가', '7,000원',
  '배송유형', '배송비 3,000원',
  '장바구니에서 상품 삭제하기',
  '할인 가능한 쿠폰이 더 있어요!스토어 쿠폰받기',
  '스토어 주문합계', '상품금액', '0원', '차감액할인금액', '0원 할인내역 열기', '주문합계', '0원',
  '할인내역',
  '합성전자스토어 찜하기합성전자',
  '합성 차량용 거치대 무선 충전',
  '합성 차량용 거치대 무선 충전',
  '프로모션 정보', '쇼킹딜',
  ' 합성 차량용 거치대 무선 충전',
  '옵션01_합성 거치대/블랙/(1개)_S000000001',
  '1쿠폰변경',
  '할인모음가', '19,900원', '판매가', '29,000원',
  '배송유형', '무료배송',
  '도움말',
  '장바구니에서 상품 삭제하기',
  '할인 가능한 쿠폰이 더 있어요!스토어 쿠폰받기',
  '스토어 주문합계', '상품금액', '0원', '차감액할인금액', '0원 할인내역 열기', '주문합계', '0원',
].join('\n');

test('reads the store-block layout of a real 11번가 cart copy', () => {
  const detection = detectShop(normalizeInput(STORE_CART));
  assert.deepEqual([detection.status, detection.shop], ['detected', 'elevenst']);
  const result = parse(STORE_CART);
  assert.deepEqual(result.items.map((i) => [i.seller, i.productName, i.option, i.quantity]), [
    ['합성문구', '합성 멀티탭 개별 스위치 5구 1.5m', '개별형(개별스위치)/16A 5구 1.5m', 1],
    ['합성문구', '합성 연장선 3m', null, 2],
    ['합성전자', '합성 차량용 거치대 무선 충전', '01_합성 거치대/블랙/(1개)_S000000001', 1],
  ]);
  const [tap, cord, mount] = result.items;
  assert.deepEqual([tap.discountedUnitPrice, tap.originalUnitPrice, tap.calculatedAmount, tap.shippingType], [9170, 11400, 9170, 'free']);
  assert.deepEqual([mount.discountedUnitPrice, mount.calculatedAmount, mount.shippingType], [19900, 19900, 'free']);
  assert.equal(cord.shippingType, 'paid');
  // 쿠폰 안내 줄, 배송 예정일, 최저가 안내는 품목이 아니다.
  assert.ok(result.items.every((i) => !/쿠폰|도착|최저가/.test(i.productName)));
  // 스토어 주문합계가 0원이어도 품목은 유지하고 경고한다.
  assert.equal(result.sellerSubtotals.length, 2);
  assert.ok(result.warnings.some((w) => w.code === 'subtotal' && /0원/.test(w.message)));
  assert.ok(!result.warnings.some((w) => w.code === 'boundary' && /품목을 찾지 못했습니다/.test(w.message)));
});

test('the store layout does not invent an item from the coupon notice after the last row', () => {
  const result = parse([
    '합성상점스토어 찜하기합성상점', '합성 공책', '1쿠폰변경', '판매가', '1,000원',
    '장바구니에서 상품 삭제하기', '할인 가능한 쿠폰이 더 있어요!스토어 쿠폰받기', '도움말',
  ].join('\n'));
  assert.deepEqual(result.items.map((i) => i.productName), ['합성 공책']);
});
