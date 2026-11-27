// 모든 입력은 합성이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { splitItemByBudget, splitSourceAmount } from '../../../src/domain/budget/index.ts';
import { applyPriceBasis, hasCouponPrice } from '../../../src/domain/purchase/price-basis.ts';
import { analyzeCart } from '../../../src/parsers/index.ts';
import { createPurchaseDraftStore } from '../../../src/storage/purchase-draft.ts';

const context = { importBatchId: 'basis', importedAt: '2026-01-01T00:00:00Z' };
const row = (name, quantity, price, sale) => [
  '상품이미지', '구매할 상품 상세 정보', '상품명:', name, '상품수량', String(quantity), '상품 수 1 증가상품 수 1 감소', '쿠폰적용',
  ...(sale === undefined ? [`상품 금액 :${price}원상품 삭제`] : [`상품 금액 :${price}원`, `${sale}원`, '상품 삭제']),
];
const items = () => analyzeCart([
  '합성상사으로 이동', '', ...row('합성 종이컵', 4, '20,800', '19,350'), ...row('합성 메모리', 1, '18,000', '16,740'),
  ...row('합성 노트', 2, '6,000'),
  '합성상사에서 담은 장바구니 상품 소계', '상품금액', '44,800원빼기', '할인금액', '2,710원더하기', '배송비', '무료배송계산값은', '주문금액', '42,090원',
].join('\n'), context, 'gmarket').parsed.items;
const values = (list) => list.map((i) => [i.discountedUnitPrice, i.calculatedAmount]);

test('쿠폰 적용 전 기준은 장바구니의 적용 전 금액을 쓰고, 되돌리면 원래 값이 된다', () => {
  const parsed = items();
  assert.deepEqual(parsed.map(hasCouponPrice), [true, true, false]);
  assert.deepEqual(values(parsed), [[null, 19350], [16740, 16740], [3000, 6000]]);
  const before = applyPriceBasis(parsed, 'before-coupon');
  assert.deepEqual(values(before.items), [[5200, 20800], [18000, 18000], [3000, 6000]]);
  assert.deepEqual(before.changedIds, [parsed[0].id, parsed[1].id]);
  assert.deepEqual(before.skippedIds, []);
  const after = applyPriceBasis(before.items, 'after-coupon');
  assert.deepEqual(values(after.items), values(parsed));
});

test('값이 바뀌면 사람의 금액 확인을 해제하고, 같은 값이면 그대로 둔다', () => {
  const parsed = items().map((i) => ({ ...i, userVerified: true }));
  const result = applyPriceBasis(parsed, 'before-coupon');
  assert.deepEqual(result.items.map((i) => i.userVerified), [false, false, true]);
  assert.equal(applyPriceBasis(result.items, 'before-coupon').changedIds.length, 0);
});

test('직접 고친 금액과 예산 분할 행은 바꾸지 않고 알려 준다', () => {
  const parsed = items();
  const edited = { ...parsed[1], priceSource: 'user', discountedUnitPrice: 15000, calculatedAmount: 15000 };
  const list = [{ ...parsed[0], budgetId: 'a', budgetName: '가' }, edited, parsed[2]];
  const split = splitItemByBudget(list, parsed[0].id, [
    { budget: { id: 'a', name: '가' }, quantity: 2, confirmedAmount: 9675 },
    { budget: { id: 'b', name: '나' }, quantity: 2, confirmedAmount: 9675 },
  ]);
  assert.equal(split.ok, true);
  const result = applyPriceBasis(split.items, 'before-coupon');
  assert.deepEqual(result.items.map((i) => i.calculatedAmount), split.items.map((i) => i.calculatedAmount));
  // 분할 행에는 두 금액이 없으므로 원본 행과 직접 고친 행만 알려 준다.
  assert.deepEqual(result.skippedIds, [parsed[0].id, parsed[1].id]);
});

test('G마켓이 아닌 쇼핑몰의 두 금액은 쿠폰 가격으로 보지 않는다', () => {
  const book = { ...items()[1], shop: 'yes24' };
  assert.equal(hasCouponPrice(book), false);
  assert.deepEqual(applyPriceBasis([book], 'before-coupon').items, [book]);
});

test('초안은 가격 기준을 저장하고, 없는 옛 초안도 연다', () => {
  const memory = new Map();
  const store = createPurchaseDraftStore({ getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) });
  const draft = { items: items(), purpose: '', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-1' };
  assert.equal(store.save(draft).status, 'saved');
  assert.equal(store.load().draft.priceBasis, undefined);
  assert.equal(store.save({ ...draft, priceBasis: 'before-coupon' }).status, 'saved');
  assert.equal(store.load().draft.priceBasis, 'before-coupon');
  assert.equal(store.save({ ...draft, priceBasis: 'other' }).status, 'invalid-draft');
});

const single = (merchandise, discount, payable) => analyzeCart([
  '합성상사으로 이동', '', ...row('합성 우드락', 2, '20,000', '18,500'),
  '합성상사에서 담은 장바구니 상품 소계', '상품금액', `${merchandise}원빼기`, '할인금액', `${discount}원더하기`,
  '배송비', '무료배송계산값은', '주문금액', `${payable}원`,
].join('\n'), context, 'gmarket').parsed.items;
const verified = (list) => list.map((i) => i.priceVerified);

test('확인 상태는 지금 금액이 업체 소계와 대조된 경우에만 남는다', () => {
  // 소계 상품금액이 적용 전 합계와 다르고, 할인액을 뺀 값만 적용 후 합계와 같다.
  const parsed = single('25,000', '6,500', '18,500');
  assert.deepEqual(verified(parsed), [true]);
  const before = applyPriceBasis(parsed, 'before-coupon').items;
  assert.deepEqual([before[0].calculatedAmount, ...verified(before)], [20000, false]);
  const after = applyPriceBasis(before, 'after-coupon').items;
  assert.deepEqual([after[0].calculatedAmount, ...verified(after)], [18500, true]);
});

test('소계 상품금액이 적용 전 합계와 같으면 적용 전 금액도 확인 상태다', () => {
  const parsed = single('20,000', '1,500', '18,500');
  const before = applyPriceBasis(parsed, 'before-coupon').items;
  assert.deepEqual(verified(before), [true]);
  assert.deepEqual(verified(applyPriceBasis(before, 'after-coupon').items), [true]);
});

test('적용 후 단가가 나누어떨어지지 않아도 대조된 적용 전 금액은 확인 상태가 된다', () => {
  const parsed = items();
  assert.deepEqual(verified(parsed), [false, true, true]);
  const before = applyPriceBasis(parsed, 'before-coupon').items;
  assert.deepEqual(verified(before), [true, true, true]);
  assert.deepEqual(verified(applyPriceBasis(before, 'after-coupon').items), [false, true, true]);
});

test('장바구니에서 선택하지 않은 상품은 어느 기준에서도 확인 상태가 아니다', () => {
  const parsed = single('0', '0', '0');
  assert.deepEqual(verified(applyPriceBasis(parsed, 'before-coupon').items), [false]);
});

test('대조 근거가 없는 옛 품목은 금액을 바꾸면 확인을 해제한다', () => {
  const old = items().map(({ amountVerification, ...rest }) => rest);
  const result = applyPriceBasis(old, 'before-coupon').items;
  assert.deepEqual(verified(result), [false, false, true]);
});

test('초안은 금액 대조 근거를 보존한다', () => {
  const memory = new Map();
  const store = createPurchaseDraftStore({ getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) });
  const list = items();
  const draft = { items: list, purpose: '', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-1' };
  assert.equal(store.save(draft).status, 'saved');
  assert.deepEqual(store.load().draft.items.map((i) => i.amountVerification), list.map((i) => i.amountVerification));
  assert.equal('amountVerification' in store.load().draft.items[2], false);
  assert.equal(store.save({ ...draft, items: [{ ...list[0], amountVerification: { beforeCoupon: 'yes' } }] }).status, 'invalid-draft');
});

const A = { id: 'a', name: '합성 가' };
const B = { id: 'b', name: '합성 나' };
const coupon = (quantity, price, sale) => analyzeCart([
  '합성상사으로 이동', '', ...row('합성 분할 품목', quantity, price, sale),
  '합성상사에서 담은 장바구니 상품 소계', '상품금액', `${price}원빼기`, '할인금액', '0원더하기',
  '배송비', '무료배송계산값은', '주문금액', `${sale}원`,
].join('\n'), context, 'gmarket').parsed.items[0];

test('적용 전 기준 품목은 적용 전 금액을 나눈다', () => {
  const [item] = applyPriceBasis([items()[0]], 'before-coupon').items;
  assert.equal(splitSourceAmount(item), 20800);
  const result = splitItemByBudget([item], item.id, [{ budget: A, quantity: 1 }, { budget: B, quantity: 3 }]);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.splitItems.map((i) => i.calculatedAmount), [5200, 15600]);
  assert.deepEqual(result.splitItems.map((i) => i.priceVerified), [true, true]);
});

test('적용 전 금액이 나누어떨어지지 않으면 그 금액에 맞춰 직접 나눈다', () => {
  const [item] = applyPriceBasis([coupon(3, '10,000', '9,000')], 'before-coupon').items;
  assert.deepEqual([item.discountedUnitPrice, splitSourceAmount(item)], [null, 10000]);
  const allocate = (first, second) => splitItemByBudget([item], item.id, [
    { budget: A, quantity: 1, confirmedAmount: first }, { budget: B, quantity: 2, confirmedAmount: second },
  ]);
  assert.equal(allocate(3000, 6000).code, 'amount-mismatch');
  assert.deepEqual(allocate(3000, 7000).splitItems.map((i) => i.calculatedAmount), [3000, 7000]);
});

test('적용 후 기준 품목은 지금처럼 적용 후 금액을 나눈다', () => {
  assert.equal(splitSourceAmount(coupon(4, '20,800', '19,200')), 19200);
});

test('나누어떨어짐 경고는 지금 금액의 단가가 없을 때만 남긴다', () => {
  const warned = (item) => item.warnings.filter((w) => /나누어떨어지지/.test(w.message)).length;
  const parsed = items()[0];
  assert.equal(warned(parsed), 1);
  const [before] = applyPriceBasis([parsed], 'before-coupon').items;
  assert.equal(warned(before), 0);
  const [after] = applyPriceBasis([before], 'after-coupon').items;
  assert.equal(warned(after), 1);
  const [odd] = applyPriceBasis([coupon(3, '10,000', '9,000')], 'before-coupon').items;
  assert.equal(warned(odd), 1);
});
