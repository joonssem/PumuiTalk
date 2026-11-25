// 모든 입력은 합성 데이터이다. 2026-11-25 작업 계획 1번(정확성 문제)의 재현 테스트.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assemble } from '../../../src/parsers/cartCommon.ts';
import { splitItemByBudget, splitSourceAmount } from '../../../src/domain/budget/index.ts';
import { canConfirmAmount, isAmountConfirmed, setAmountConfirmed } from '../../../src/domain/purchase/amount.ts';
import {
  applyShippingConfirmations, confirmShippingFee, listShippingPending, reviewShippingGroups,
} from '../../../src/domain/shipping/index.ts';
import { buildPurchaseMessage, parsePurchaseMessage, REQUEST_ID_PATTERN } from '../../../src/messenger/index.ts';
import { createManualItem, editItem } from '../../../src/pages/purchase-request/model.ts';
import { createPurchaseDraftStore, createRequestNumber, startNewRequestDraft } from '../../../src/storage/purchase-draft.ts';

const context = { importBatchId: 'acc', importedAt: '2026-01-01T00:00:00Z' };
const A = { id: 'b-a', name: '합성 예산A' };
const B = { id: 'b-b', name: '합성 예산B' };
const halves = [{ budget: A, quantity: 1 }, { budget: B, quantity: 1 }];

const cartDraft = (extra = {}) => ({
  seller: '합성업체', productName: '합성 품목', productId: null, productUrl: null, option: null,
  quantity: 2, unit: '개', original: null, payable: 10000, priceBasis: 'total', shipping: null,
  evidence: [], warnings: [], ...extra,
});
const parsed = (...drafts) => assemble('gmarket', 'test', [{ seller: '합성업체', drafts, subtotal: null }], context);
const parsedItem = (extra) => parsed(cartDraft(extra)).items[0];
const message = (items, shippingGroups = []) => {
  const built = buildPurchaseMessage({ purpose: '합성', requestId: 'REQ-ACC', items, shippingGroups });
  assert.equal(built.ok, true);
  return built;
};

// ---- 새 요청 ----

test('새 요청은 새 번호를 만들고 목록·목적·배송비를 비우며 예산 목록과 요청 부서는 남긴다', () => {
  const before = {
    items: [createManualItem('gmarket', '합성 지난 품목')], purpose: '합성 지난 목적',
    recentBudgets: [A], favoriteBudgets: [B], requestNumber: 'PT-old', requestDepartment: 'grade-2',
    shippingGroups: parsed(cartDraft({ shipping: bundle(3000) })).shippingGroups,
    shippingConfirmations: [{ groupId: 'g', fee: 0, budgetId: null, confirmedAt: 'x', basis: 'x' }],
  };
  const snapshot = JSON.stringify(before);
  const next = startNewRequestDraft(before, 'PT-new');
  assert.deepEqual(next, {
    items: [], purpose: '', recentBudgets: [A], favoriteBudgets: [B], requestNumber: 'PT-new',
    requestDepartment: 'grade-2', shippingGroups: [], shippingConfirmations: [], shippingDeferrals: [],
  });
  assert.equal(JSON.stringify(before), snapshot);
});

test('요청번호는 매번 다르고 메시지 형식에 맞는다', () => {
  const [first, second] = [createRequestNumber(), createRequestNumber()];
  assert.notEqual(first, second);
  assert.match(first, REQUEST_ID_PATTERN);
});

// ---- 금액 확인 ----

test('사용자가 금액을 확인하면 확인 합계에 들어가고 수량·단가를 고치면 해제된다', () => {
  const manual = editItem(createManualItem('gmarket', '합성 직접 등록'), { discountedUnitPrice: 1000 });
  assert.equal(isAmountConfirmed(manual), false);
  const confirmed = setAmountConfirmed(manual, true);
  assert.equal(isAmountConfirmed(confirmed), true);
  assert.equal(message([confirmed]).message.totals.confirmed, 1000);
  assert.equal(isAmountConfirmed(setAmountConfirmed(confirmed, false)), false);
  assert.equal(isAmountConfirmed(editItem(confirmed, { quantity: 2 })), false);
  assert.equal(isAmountConfirmed(editItem(confirmed, { discountedUnitPrice: 900 })), false);
  assert.equal(manual.userVerified, false);
});

test('상품금액이 없는 품목은 확인할 수 없다', () => {
  const empty = createManualItem('gmarket', '합성 금액 없음');
  assert.equal(canConfirmAmount(empty), false);
  assert.equal(setAmountConfirmed(empty, true).userVerified, false);
});

test('확인한 품목을 단가대로 분할하면 확인이 이어지고, 금액을 직접 나누면 다시 확인한다', () => {
  const even = setAmountConfirmed(parsedItem(), true);
  const bySplit = splitItemByBudget([even], even.id, halves);
  assert.deepEqual(bySplit.splitItems.map((row) => row.userVerified), [true, true]);
  const odd = setAmountConfirmed(parsedItem({ quantity: 3 }), true);
  const byHand = splitItemByBudget([odd], odd.id, [
    { budget: A, quantity: 1, confirmedAmount: 3000 }, { budget: B, quantity: 2, confirmedAmount: 7000 },
  ]);
  assert.deepEqual(byHand.splitItems.map((row) => row.userVerified), [false, false]);
});

// ---- 수정 후 분할 ----

test('단가를 고친 뒤 분할하면 고친 금액을 나눈다', () => {
  const item = editItem(parsedItem(), { discountedUnitPrice: 6000 });
  assert.equal(splitSourceAmount(item), 12000);
  const result = splitItemByBudget([item], item.id, halves);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.splitItems.map((row) => row.calculatedAmount), [6000, 6000]);
});

test('수량을 고친 뒤 분할해도 고친 금액을 나눈다', () => {
  const item = editItem(parsedItem(), { quantity: 4 });
  assert.equal(splitSourceAmount(item), 20000);
  const result = splitItemByBudget([item], item.id, [{ budget: A, quantity: 1 }, { budget: B, quantity: 3 }]);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.splitItems.map((row) => row.calculatedAmount), [5000, 15000]);
});

test('단가를 모르는 품목의 수량을 고치면 옛 표시 금액으로 나누지 않는다', () => {
  const item = editItem(parsedItem({ quantity: 3 }), { quantity: 4 });
  assert.equal(item.calculatedAmount, null);
  assert.equal(splitSourceAmount(item), null);
  const result = splitItemByBudget([item], item.id, [
    { budget: A, quantity: 2, confirmedAmount: 5000 }, { budget: B, quantity: 2, confirmedAmount: 5000 },
  ]);
  assert.deepEqual([result.ok, result.code], [false, 'amount-unconfirmed']);
});

// ---- 나누어떨어지지 않는 총액 ----

test('수량으로 나누어떨어지지 않아도 총액은 메시지에 전달하고 단가만 미확인으로 둔다', () => {
  const item = parsedItem({ quantity: 3 });
  assert.deepEqual([item.discountedUnitPrice, item.calculatedAmount], [null, 10000]);
  const built = message([item]);
  assert.match(built.text, /단가: 미확인/);
  assert.match(built.text, /상품금액: 10,000원 \(확인 전\)/);
  assert.equal(built.message.totals.unknownCount, 0);
  assert.equal(parsePurchaseMessage(built.text).status, 'parsed');
});

test('수량을 읽지 못한 품목의 금액은 계산 금액으로 확정하지 않는다', () => {
  assert.equal(parsedItem({ quantity: null }).calculatedAmount, null);
});

// ---- 묶음의 일부만 담은 배송비 ----

function bundle(fee) {
  return { type: 'bundle', fee, threshold: null, bundle: true, evidence: { start: 0, end: 0, kind: 'shipping' } };
}
const bundleCart = (fee = 3000) => parsed(
  cartDraft({ productName: '합성 첫째', shipping: bundle(fee) }),
  cartDraft({ productName: '합성 둘째', shipping: bundle(fee) }),
);

test('가져온 묶음의 일부만 담으면 배송비를 한 번에 확인하는 대상으로 내지 않는다', () => {
  for (const fee of [3000, 0]) {
    const cart = bundleCart(fee);
    const added = [cart.items[0]];
    const [pending] = listShippingPending(cart.shippingGroups, added, []);
    assert.deepEqual([pending.reason, pending.itemIds, pending.suggestedFee], ['partial-group', [added[0].id], fee]);
    assert.equal(reviewShippingGroups(cart.shippingGroups, added).groups[0].selection, 'partial');
    const built = message(added, applyShippingConfirmations(cart.shippingGroups, added, []));
    assert.deepEqual([built.message.totals.shippingConfirmedGroups, built.message.totals.shippingUnconfirmedGroups], [0, 1]);
  }
});

test('담은 뒤 선택을 해제해도 일부 담기이며 사람이 확정하면 그 값을 쓴다', () => {
  const cart = bundleCart();
  const items = [cart.items[0], { ...cart.items[1], selected: false }];
  assert.equal(listShippingPending(cart.shippingGroups, items, [])[0].reason, 'partial-group');
  const user = confirmShippingFee(cart.shippingGroups, items, [], {
    groupId: cart.shippingGroups[0].id, fee: 2500, confirmedAt: '2026-01-01T00:00:00Z',
  });
  assert.deepEqual(listShippingPending(cart.shippingGroups, items, user.confirmations), []);
  assert.equal(applyShippingConfirmations(cart.shippingGroups, items, user.confirmations)[0].confirmedFee, 2500);
});

test('묶음을 모두 담으면 분할해도 한 번에 확인할 수 있고, 분할 행 하나를 빼면 일부 담기가 된다', () => {
  const cart = bundleCart();
  const split = splitItemByBudget(cart.items, cart.items[0].id, halves);
  const assigned = split.items.map((row) => ({ ...row, budgetId: A.id, budgetName: A.name }));
  assert.equal(listShippingPending(cart.shippingGroups, assigned, [])[0].reason, 'confirm');
  const dropped = assigned.map((row) => (row.id === split.splitItems[0].id ? { ...row, selected: false } : row));
  assert.equal(listShippingPending(cart.shippingGroups, dropped, [])[0].reason, 'partial-group');
});

test('담당자에게 맡긴 기록은 초안에 저장·복구하고 새 요청에서 비운다', () => {
  const memory = new Map();
  const store = createPurchaseDraftStore({ getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) });
  const draft = {
    items: [], purpose: '합성', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-x',
    shippingDeferrals: [{ key: 'g', basis: 'b', extra: '저장 안 함' }],
  };
  assert.equal(store.save(draft).status, 'saved');
  assert.deepEqual(store.load().draft.shippingDeferrals, [{ key: 'g', basis: 'b' }]);
  assert.deepEqual(startNewRequestDraft(draft, 'PT-y').shippingDeferrals, []);
  assert.equal(store.save({ ...draft, shippingDeferrals: [{ key: 1 }] }).status, 'invalid-draft');
});
