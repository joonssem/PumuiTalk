// 모든 입력은 합성이다. 2026-11-25에 확인한 실제 복사본의 줄 구조만 본떴다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmShippingFee, listShippingPending } from '../../src/domain/shipping/index.ts';
import { analyzeCart } from '../../src/parsers/index.ts';

const context = { importBatchId: 'real', importedAt: '2026-01-01T00:00:00Z' };
const parse = (lines, shop) => analyzeCart(lines.join('\n'), context, shop).parsed;
const groupOf = (result, item) => result.shippingGroups.find((g) => g.id === item.shippingGroupId);

// ---- G마켓 ----

const gmarketRow = (name, option, price) => [
  ...(name === null ? [] : ['상품이미지']), '구매할 상품 상세 정보', ...(name === null ? [] : ['상품명:', name]),
  '옵션선택 정보', option, '상품수량', '1', '상품 수 1 증가상품 수 1 감소', '쿠폰적용', `상품 금액 :${price}원상품 삭제`,
];
const gmarketSubtotal = (seller, merchandise, discount, shippingLabel, shipping, payable) => [
  `${seller}에서 담은 장바구니 상품 소계`, '상품금액', `${merchandise}원빼기`, '할인금액', `${discount}원더하기`,
  shippingLabel, `${shipping}계산값은`, '주문금액', `${payable}원`,
];

test('G마켓: 상품명 없이 이어지는 옵션 행은 앞 상품의 다른 옵션으로 각각 남긴다', () => {
  const result = parse([
    '합성상사으로 이동', '',
    ...gmarketRow('합성 라벨 세트', '종류A', '450'),
    ...gmarketRow(null, '종류B', '450'),
    ...gmarketRow(null, '종류C', '450'),
    '배송비80,000원 이상 구매 시 무료3,000원',
    ...gmarketSubtotal('합성상사', '1,350', '0', '묶음배송비 적용 중', '3,000원', '4,350'),
  ], 'gmarket');
  assert.deepEqual(result.items.map((i) => [i.productName, i.option, i.quantity, i.calculatedAmount]), [
    ['합성 라벨 세트', '종류A', 1, 450], ['합성 라벨 세트', '종류B', 1, 450], ['합성 라벨 세트', '종류C', 1, 450],
  ]);
  assert.equal(result.shippingGroups.length, 1);
  assert.deepEqual(
    [result.shippingGroups[0].itemIds.length, result.shippingGroups[0].displayedFee, result.shippingGroups[0].freeShippingThreshold],
    [3, 3000, 80000],
  );
  assert.deepEqual([result.sellerSubtotals[0].shipping, result.sellerSubtotals[0].payable], [3000, 4350]);
  assert.ok(result.items.every((i) => i.priceVerified && i.warnings.length === 0));
});

test('G마켓: 소계가 할인 전 금액이면 상품금액에서 할인액을 뺀 값으로 대조한다', () => {
  const result = parse([
    '합성상사으로 이동', '', ...gmarketRow('합성 보조배터리', '검정', '19,800'),
    ...gmarketSubtotal('합성상사', '23,900', '4,100', '배송비', '무료배송', '19,800'),
  ], 'gmarket');
  const [item] = result.items;
  assert.equal(item.priceVerified, true);
  assert.equal(result.sellerSubtotals[0].selectionScope, 'all');
  assert.deepEqual([item.shippingType, item.displayedShippingFee], ['free', 0]);
  assert.deepEqual(result.warnings, []);
});

// ---- YES24 ----

const yesRow = (title, original, sale, quantity, total) => [
  ...(title === null ? [] : [title, `${original}원 ${sale}원 (10% 할인) YES포인트 500원`, '소득공제']),
  String(quantity), '', '수량감소수량증가', `변경    ${total}원    `, '내일', '(11/26, 목)', '도착예정', '',
  '하루배송', '주문하기', '나중에 주문', '리스트에 넣기', '삭제', '        ',
];

test("YES24: '[도서]' 표시가 없는 세트 상품도 별도 품목으로 읽고 앞 품목 금액을 바꾸지 않는다", () => {
  const result = parse([
    ...yesRow('[도서] 합성 첫째 책', '16,800', '15,120', 5, '75,600'),
    ...yesRow('합성 계절 4권 세트', '53,000', '47,700', 5, '238,500'),
    ...yesRow('[도서] 합성 셋째 책 15', '16,800', '15,120', 1, '15,120'),
  ], 'yes24');
  assert.deepEqual(result.items.map((i) => [i.productName, i.quantity, i.discountedUnitPrice, i.calculatedAmount]), [
    ['합성 첫째 책', 5, 15120, 75600], ['합성 계절 4권 세트', 5, 47700, 238500], ['합성 셋째 책 15', 1, 15120, 15120],
  ]);
  assert.ok(result.items.every((i) => i.warnings.length === 0));
});

test('YES24: 세트 상품만 복사해도 읽는다', () => {
  const result = parse(yesRow('합성 전집 세트', '65,900', '59,310', 1, '59,310'), 'yes24');
  assert.deepEqual(result.items.map((i) => [i.productName, i.calculatedAmount]), [['합성 전집 세트', 59310]]);
});

test('YES24: 앞이 잘려 상품명이 없는 행은 만들지 않고 알린다', () => {
  const result = parse([
    ...yesRow(null, null, null, 1, '17,100'),
    ...yesRow('[도서] 합성 책', '13,000', '11,700', 1, '11,700'),
  ], 'yes24');
  assert.deepEqual(result.items.map((i) => [i.productName, i.calculatedAmount]), [['합성 책', 11700]]);
  assert.ok(result.warnings.some((w) => w.code === 'boundary' && w.message.includes('17,100원')));
});

// ---- 11번가 ----

const elevenRow = (name, option, quantity, price, fee, threshold) => [
  name, name, name, `옵션${option}`, '내일 11/26(목) 도착도착예정 도움말 툴팁열기', `${quantity}쿠폰변경`,
  '할인모음가', `${price}원`, '찜하기바로구매    ', '배송유형', '배송비', '', '도움말', '배송비', `${fee}원`, '',
  ...(threshold === null ? [] : [`이 상품 ${threshold}원 이상 무료`, '']), '장바구니에서 상품 삭제하기',
];
const elevenTotal = (merchandise, shipping, payable) => [
  '스토어 주문합계', '상품금액', `${merchandise}원`, ...(shipping === null ? [] : ['배송비', `${shipping}원`]),
  '차감액할인금액', '0원 할인내역 열기', '주문합계', `${payable}원`, '할인내역',
];

test('11번가: 묶음 배송 안내 줄은 상품명이 아니며 앞의 상품들을 한 배송비로 묶는다', () => {
  const result = parse([
    '합성화원스토어 찜하기합성화원',
    ...elevenRow('합성 허브', '바질', 1, '2,250', '3,500', '80,000'),
    ...elevenRow('합성 허브', '타임', 1, '2,500', '3,500', '80,000'),
    '2개 상품 함께 주문시 묶음 배송비 3,500원', '', '상품 추가하기',
    ...elevenRow('합성 파슬리', 'H27', 1, '2,250', '3,500', '80,000'),
    ...elevenTotal('7,000', '7,000', '14,000'),
  ], 'elevenst');
  assert.deepEqual(result.items.map((i) => [i.productName, i.option, i.calculatedAmount]), [
    ['합성 허브', '바질', 2250], ['합성 허브', '타임', 2500], ['합성 파슬리', 'H27', 2250],
  ]);
  const [basil, thyme, parsley] = result.items;
  assert.equal(basil.shippingGroupId, thyme.shippingGroupId);
  assert.notEqual(parsley.shippingGroupId, basil.shippingGroupId);
  for (const item of [basil, parsley]) {
    assert.deepEqual([groupOf(result, item).displayedFee, groupOf(result, item).freeShippingThreshold], [3500, 80000]);
  }
  assert.deepEqual(result.warnings, []);
});

test('11번가: 여러 줄의 배송비와 무료 조건을 읽는다', () => {
  const result = parse([
    '합성식물스토어 찜하기합성식물',
    ...elevenRow('합성 화분', '소형', 7, '65,800', '3,000', null),
    ...elevenTotal('65,800', '3,000', '68,800'),
    '합성용기스토어 찜하기합성용기',
    ...elevenRow('합성 용기', '뚜껑', 1, '6,000', '3,000', '50,000'),
  ], 'elevenst');
  const [pot, box] = result.items;
  assert.deepEqual([pot.shippingType, pot.displayedShippingFee, pot.freeShippingThreshold], ['paid', 3000, null]);
  assert.deepEqual([box.shippingType, box.displayedShippingFee, box.freeShippingThreshold], ['conditional', 3000, 50000]);
  assert.equal(result.shippingGroups.length, 2);
});

// 사용자 확인(2026-11-25): 복수 수량의 표시 금액은 수량을 합친 금액이고,
// 묶음 안내가 없어도 같은 업체의 같은 배송비는 한 번만 부과된다.
test('11번가: 복수 수량의 표시 금액은 소계로 확인할 수 없어도 합친 금액으로 읽는다', () => {
  const result = parse([
    '합성장식스토어 찜하기합성장식',
    ...elevenRow('합성 장식볼', '빨강', 3, '2,940', '3,000', '50,000'),
    ...elevenTotal('0', null, '0'),
  ], 'elevenst');
  const [item] = result.items;
  assert.deepEqual([item.quantity, item.discountedUnitPrice, item.calculatedAmount], [3, 980, 2940]);
  assert.equal(item.priceVerified, false);
  assert.ok(item.warnings.every((w) => w.code !== 'price'));
});

test('11번가: 묶음 안내가 없어도 같은 업체의 같은 배송비는 한 번만 부과하는 묶음이다', () => {
  const result = parse([
    '합성소품스토어 찜하기합성소품',
    ...elevenRow('합성 화분', '소형', 7, '65,800', '3,000', null),
    ...elevenRow('합성 모자', '초록', 6, '1,800', '3,000', null),
    ...elevenRow('합성 모자', '아이보리', 6, '1,800', '3,000', null),
    ...elevenTotal('65,800', '3,000', '68,800'),
  ], 'elevenst');
  assert.equal(result.shippingGroups.length, 1);
  const [group] = result.shippingGroups;
  assert.deepEqual([group.itemIds.length, group.displayedFee, group.expectedFee], [3, 3000, 3000]);
  assert.ok(result.items.every((i) => i.shippingGroupId === group.id));
  assert.ok(result.warnings.every((w) => w.code !== 'shipping'));
});

test('11번가: 소계의 배송비가 품목별 배송비의 합이면 따로 부과된 것으로 둔다', () => {
  const result = parse([
    '합성소품스토어 찜하기합성소품',
    ...elevenRow('합성 모자', '초록', 1, '1,800', '3,000', null),
    ...elevenRow('합성 모자', '아이보리', 1, '1,800', '3,000', null),
    ...elevenTotal('3,600', '6,000', '9,600'),
  ], 'elevenst');
  assert.equal(result.shippingGroups.length, 2);
  assert.deepEqual(result.warnings, []);
});

test('11번가: 같은 업체의 배송비나 무료 조건이 서로 다르면 묶지 않는다', () => {
  const result = parse([
    '합성소품스토어 찜하기합성소품',
    ...elevenRow('합성 모자', '초록', 1, '1,800', '3,000', null),
    ...elevenRow('합성 용기', '뚜껑', 1, '6,000', '2,500', null),
    ...elevenRow('합성 장식', '금색', 1, '2,000', '3,000', '50,000'),
  ], 'elevenst');
  assert.equal(result.shippingGroups.length, 3);
});

// 사용자 결정(2026-11-25): 업체 소계와 주문합계가 모두 0원이면 쇼핑몰에서 선택하지 않은 업체로 보고 선택을 해제한다.
test('주문합계가 0원인 업체의 상품은 남기되 선택을 해제하고 알린다', () => {
  const result = parse([
    '합성식물스토어 찜하기합성식물',
    ...elevenRow('합성 화분', '소형', 1, '6,000', '3,000', null),
    ...elevenRow('합성 모자', '초록', 1, '1,800', '3,000', null),
    ...elevenTotal('6,000', '3,000', '9,000'),
    '합성용기스토어 찜하기합성용기',
    ...elevenRow('합성 용기', '뚜껑', 1, '6,000', '3,000', '50,000'),
    ...elevenTotal('0', null, '0'),
  ], 'elevenst');
  // 일부만 반영한 소계는 어느 상품인지 확정할 수 없으므로 선택을 유지한다.
  assert.deepEqual(result.items.map((i) => [i.productName, i.selected]), [['합성 화분', true], ['합성 모자', true], ['합성 용기', false]]);
  const box = result.items[2];
  assert.ok(box.warnings.some((w) => w.code === 'selection' && w.message.includes('선택을 해제')));
  assert.ok(result.warnings.some((w) => w.code === 'subtotal' && w.message.includes('0원') && w.message.includes('선택을 해제')));
});

// 사용자 결정(2026-11-25): 배송비 표시가 없는 YES24 복사본은 전체를 한 번에 확인한다.
test('YES24: 배송비가 없는 실제 복사본은 모든 품목을 배송비 미확인 묶음 하나로 둔다', () => {
  const result = parse([
    ...yesRow('[도서] 합성 첫째 책', '16,800', '15,120', 5, '75,600'),
    ...yesRow('합성 세트', '53,000', '47,700', 1, '47,700'),
  ], 'yes24');
  assert.equal(result.shippingGroups.length, 1);
  const [group] = result.shippingGroups;
  assert.deepEqual([group.itemIds.length, group.displayedFee, group.expectedFee, group.freeShippingThreshold], [2, null, null, null]);
  assert.ok(result.items.every((i) => i.shippingGroupId === group.id && i.shippingType === 'unknown' && i.displayedShippingFee === null));
  assert.deepEqual(listShippingPending(result.shippingGroups, result.items, []).map((p) => [p.reason, p.itemIds.length]), [['no-fee', 2]]);
  const confirmed = confirmShippingFee(result.shippingGroups, result.items, [], { groupId: group.id, fee: 0, confirmedAt: context.importedAt });
  assert.deepEqual(listShippingPending(result.shippingGroups, result.items, confirmed.confirmations), []);
});

// 업체 합계에 일부 상품만 반영되면 어느 상품인지 알 수 없으므로, 그 업체의 품목마다 요청할 상품인지 확인하게 표시한다.
test('합계에 일부만 반영된 업체의 품목에는 선택 확인 표시를 남기고, 전체가 반영된 업체에는 남기지 않는다', () => {
  const result = parse([
    '합성식물스토어 찜하기합성식물',
    ...elevenRow('합성 화분', '소형', 1, '6,000', '3,000', null),
    ...elevenRow('합성 모자', '초록', 1, '1,800', '3,000', null),
    ...elevenTotal('6,000', '3,000', '9,000'),
    '합성용기스토어 찜하기합성용기',
    ...elevenRow('합성 용기', '뚜껑', 1, '6,000', '3,000', '50,000'),
    ...elevenTotal('6,000', '3,000', '9,000'),
  ], 'elevenst');
  assert.deepEqual(
    result.items.map((i) => [i.selected, i.warnings.some((w) => w.code === 'selection' && w.message.includes('일부만 반영'))]),
    [[true, true], [true, true], [true, false]],
  );
});
