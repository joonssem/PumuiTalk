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
  // 첫 업체는 소계 6,000원과 맞는 상품이 하나뿐이라 다른 상품의 선택을 해제한다.
  assert.deepEqual(result.items.map((i) => [i.productName, i.selected]), [['합성 화분', true], ['합성 모자', false], ['합성 용기', false]]);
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

// 업체 합계에 일부 상품만 반영되고 합이 맞는 조합이 하나뿐이면 그 상품만 선택한다(2026-11-25 사용자 결정).
const subsetStore = (rows, merchandise) => parse([
  '합성식물스토어 찜하기합성식물',
  ...rows.flatMap(([name, amount]) => elevenRow(name, '기본', 1, amount, '3,000', null)),
  ...elevenTotal(merchandise, '3,000', '9,000'),
  '합성용기스토어 찜하기합성용기',
  ...elevenRow('합성 용기', '뚜껑', 1, '6,000', '3,000', '50,000'),
  ...elevenTotal('6,000', '3,000', '9,000'),
], 'elevenst');
const states = (result) => result.items.map((i) => [i.selected, i.warnings.filter((w) => w.code === 'selection').length]);

test('합계와 맞는 조합이 하나뿐이면 그 상품만 선택하고 해제한 상품과 전체 알림으로 알린다', () => {
  const result = subsetStore([['합성 화분', '6,000'], ['합성 모자', '1,800'], ['합성 장갑', '2,500']], '8,500');
  assert.deepEqual(states(result), [[true, 0], [false, 1], [true, 0], [true, 0]]);
  assert.match(result.items[1].warnings.find((w) => w.code === 'selection').message, /선택을 해제했습니다/);
  const notice = result.warnings.find((w) => w.code === 'subtotal' && w.message.includes('합성식물'));
  assert.match(notice.message, /8,500원과 맞는 상품 2개만 선택.*1개/);
  assert.equal(result.sellerSubtotals[0].selectionScope, 'subset');
  // 합계에서 거꾸로 고른 상품의 금액은 확인됐다고 보지 않는다.
  assert.deepEqual(result.items.slice(0, 3).map((i) => i.priceVerified), [false, false, false]);
});

test('합이 맞는 조합이 여럿이면 어느 상품인지 정하지 않고 모두 선택한 채 확인을 요청한다', () => {
  const result = subsetStore([['합성 화분', '6,000'], ['합성 모자', '6,000'], ['합성 장갑', '2,500']], '8,500');
  assert.deepEqual(states(result), [[true, 1], [true, 1], [true, 1], [true, 0]]);
  assert.match(result.items[0].warnings.find((w) => w.code === 'selection').message, /일부만 반영/);
});

test('합이 맞는 조합이 없으면 선택을 바꾸지 않는다', () => {
  const result = subsetStore([['합성 화분', '6,000'], ['합성 모자', '1,800']], '5,000');
  // 알림의 금액은 천 단위를 구분한다.
  assert.ok(result.warnings.some((w) => w.message.includes('5,000원') && w.message.includes('7,800원')));
  assert.deepEqual(result.warnings.filter((w) => /\d{4,}원/.test(w.message)), []);
  assert.deepEqual(result.items.map((i) => i.selected), [true, true, true]);
});

// ---- YES24 구역별 합계 (2026-11-25 두 번째 실제 복사본의 줄 구조) ----

const yesBlock = (title, price, { option = null, status = '내일' } = {}) => [
  title, `${price}원 ${price}원 (0% 할인) YES포인트 0원`, '소득공제', ...(option === null ? [] : [`선택사항 : ${option} 옵션변경`, '']),
  '1', '', '수량감소수량증가', `변경    ${price}원    `, status, '주문하기', '나중에 주문', '리스트에 넣기', '삭제', '        ',
];
const yesOwnTotal = (merchandise, fee) =>
  `예스24배송 상품 총 금액 : ${merchandise}원 ( + 배송비 ${fee}원 ) | YES포인트 총 적립액 : 0원 (기본 : 0원)`;
const yesVendor = (seller, note, rows, merchandise, fee) => [
  ` 업체배송 : ${seller} 판매자 상품 더보기 `, `배송비안내 : ${note}`, '상품정보    수량    상품금액    배송정보    주문', '        ',
  ...rows, `업체배송(${seller}) 상품 총 금액 : ${merchandise}원 ( + 배송비 ${fee}원 ) | YES포인트 총 적립액 : 0원 (기본 : 0원)`,
];
const conditionalNote = '합성셀러에서 50,000원이상 구매시 무료배송 (배송비 3,000원)';

test('YES24: 구역별 합계로 판매업체, 금액 확인, 배송비를 읽는다', () => {
  const result = parse([
    ...yesBlock('[도서] 합성 첫째 책', '13,500'),
    ...yesBlock('합성 분류 없는 세트', '9,300'),
    yesOwnTotal('22,800', '0'),
    ...yesVendor('합성전집(전집)', '무료', yesBlock('[전집] 합성 전집', '81,000'), '81,000', '0'),
    ...yesVendor('합성셀러', conditionalNote,
      [...yesBlock('[문구/GIFT] [합성] 합성 메모지', '7,100'), ...yesBlock('[문구/GIFT] 합성 펜', '11,200')], '18,300', '3,000'),
  ], 'yes24');
  assert.deepEqual(result.items.map((i) => [i.productName, i.seller, i.calculatedAmount, i.priceVerified, i.selected]), [
    ['합성 첫째 책', '예스24배송', 13500, true, true], ['합성 분류 없는 세트', '예스24배송', 9300, true, true],
    ['합성 전집', '합성전집(전집)', 81000, true, true],
    ['[합성] 합성 메모지', '합성셀러', 7100, true, true], ['합성 펜', '합성셀러', 11200, true, true],
  ]);
  assert.deepEqual(result.items.slice(0, 3).map((i) => [i.shippingType, i.displayedShippingFee, i.shippingFeeConfirmed]),
    [['free', 0, false], ['free', 0, false], ['free', 0, false]]);
  assert.deepEqual(result.shippingGroups.map((g) => [g.seller, g.itemIds.length, g.displayedFee, g.freeShippingThreshold, g.confirmedFee]),
    [['합성셀러', 2, 3000, 50000, null]]);
  assert.deepEqual(result.sellerSubtotals.map((s) => [s.seller, s.merchandise, s.shipping, s.payable, s.selectionScope]), [
    ['예스24배송', 22800, 0, 22800, 'all'], ['합성전집(전집)', 81000, 0, 81000, 'all'], ['합성셀러', 18300, 3000, 21300, 'all'],
  ]);
  assert.deepEqual(result.warnings, []);
});

test('YES24: 선택사항은 옵션으로 읽고 옵션없음은 비운다', () => {
  const result = parse([
    ...yesBlock('[문구/GIFT] 합성 형광펜', '6,000', { option: 'SYN-5C' }),
    ...yesBlock('[문구/GIFT] 합성 싸인펜', '11,200', { option: '[0000000]옵션없음' }),
    yesOwnTotal('17,200', '0'),
  ], 'yes24');
  assert.deepEqual(result.items.map((i) => i.option), ['SYN-5C', null]);
});

test('YES24: 절판·일시품절 상품은 남기되 선택을 해제하고 합계 대조에서 뺀다', () => {
  const result = parse([
    ...yesBlock('[도서] 합성 파는 책', '13,500'),
    ...yesBlock('[도서] 합성 절판 책', '10,800', { status: '절판' }),
    ...yesBlock('[문구/GIFT] 합성 품절 펜', '3,500', { status: '일시품절' }),
    yesOwnTotal('13,500', '0'),
  ], 'yes24');
  assert.deepEqual(result.items.map((i) => [i.selected, i.priceVerified]), [[true, true], [false, false], [false, false]]);
  assert.match(result.items[1].warnings.find((w) => w.code === 'selection').message, /절판.*선택을 해제/);
  assert.match(result.items[2].warnings.find((w) => w.code === 'selection').message, /일시품절/);
  assert.deepEqual(result.warnings, []);
});

test('YES24: 합계가 읽은 상품보다 크면 복사하지 않은 상품이 있을 수 있다고 알린다', () => {
  const result = parse([...yesBlock('[도서] 합성 책', '13,500'), yesOwnTotal('1,702,970', '0')], 'yes24');
  assert.deepEqual(result.items.map((i) => [i.selected, i.priceVerified]), [[true, false]]);
  assert.match(result.warnings.find((w) => w.code === 'subtotal').message, /1,702,970원.*13,500원.*복사하지 않은 상품/);
});

test('YES24: 합계가 0원인 구역은 선택을 해제하고, 합과 맞는 조합이 하나면 그 상품만 선택한다', () => {
  const result = parse([
    ...yesVendor('합성셀러', conditionalNote, yesBlock('[전집] 합성 해제 전집', '81,000'), '0', '0'),
    ...yesVendor('합성문구', '무료',
      [...yesBlock('[문구/GIFT] 합성 가위', '7,100'), ...yesBlock('[문구/GIFT] 합성 자', '11,200')], '11,200', '0'),
  ], 'yes24');
  assert.deepEqual(result.items.map((i) => i.selected), [false, false, true]);
});

test('YES24: 마지막 합계 뒤에 잘려 남은 상품은 배송비 미확인 묶음으로 둔다', () => {
  const result = parse([
    ...yesBlock('[도서] 합성 첫째 책', '13,500'), yesOwnTotal('13,500', '0'),
    ...yesBlock('[도서] 합성 둘째 책', '9,000'), ...yesBlock('[도서] 합성 셋째 책', '8,000'),
  ], 'yes24');
  assert.deepEqual(result.items.map((i) => [i.shippingType, i.priceVerified]), [['free', true], ['unknown', false], ['unknown', false]]);
  assert.deepEqual(result.shippingGroups.map((g) => [g.itemIds.length, g.displayedFee]), [[2, null]]);
});
