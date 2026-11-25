// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assignBudget } from '../../../src/domain/budget/index.ts';
import {
  applyShippingConfirmations, confirmShippingFee, createManualShippingGroup, deriveCartShipping, reviewShippingGroups,
} from '../../../src/domain/shipping/index.ts';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '합성문구', productId: id, productName: `합성 ${id}`,
    option: null, productUrl: null, quantity: 1, unit: '개', selected: true, originalUnitPrice: null,
    discountedUnitPrice: 4000, displayedOriginalAmount: null, displayedPayableAmount: 4000, discountAmount: null,
    calculatedAmount: 4000, priceSource: 'line-total', priceVerified: true, shippingGroupId: null,
    displayedShippingFee: null, shippingType: 'unknown', freeShippingThreshold: null, shippingFeeConfirmed: false,
    budgetId: null, budgetName: null, purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't',
    warnings: [], sourceEvidence: [], userVerified: false, ...overrides,
  };
}
function group(id, overrides = {}) {
  return {
    id, shop: 'gmarket', seller: '합성문구', itemIds: [], displayedFee: 3000, freeShippingThreshold: null,
    expectedFee: 3000, confirmedFee: null, confirmedAt: null, budgetId: null, ...overrides,
  };
}
const AT = '2026-11-24T09:00:00.000Z';
const statusOf = (groups, result) => Object.fromEntries(
  reviewShippingGroups(groups, result.items, result.confirmations).groups.map((g) => [g.groupId, [g.status, g.confirmedFee]]),
);

test('displayed cart fees are filled in automatically without being stored as user confirmations', () => {
  const groups = [
    group('paid'),
    group('bundle', { itemIds: ['b1', 'b2'] }),
    group('cond-under', { displayedFee: 3000, expectedFee: null, freeShippingThreshold: 100000 }),
    group('cond-over', { displayedFee: 3000, expectedFee: null, freeShippingThreshold: 5000 }),
  ];
  const items = [
    item('p', { shippingGroupId: 'paid' }),
    item('b1', { shippingGroupId: 'bundle' }), item('b2', { shippingGroupId: 'bundle' }),
    item('u', { shippingGroupId: 'cond-under' }),
    item('o1', { shippingGroupId: 'cond-over' }), item('o2', { shippingGroupId: 'cond-over' }),
    item('free', { shippingType: 'free', displayedShippingFee: 0 }),
  ];
  const result = deriveCartShipping(groups, items, []);
  assert.deepEqual(statusOf(groups, result), {
    paid: ['confirmed', 3000], bundle: ['confirmed', 3000], 'cond-under': ['confirmed', 3000], 'cond-over': ['confirmed', 0],
  });
  assert.deepEqual(result.autoGroupIds, ['paid', 'bundle', 'cond-under', 'cond-over']);
  // 그룹 없는 무료배송 품목은 장바구니 표시대로 무료 확인으로 본다.
  assert.equal(result.items.find((i) => i.id === 'free').shippingFeeConfirmed, true);
  assert.deepEqual(result.autoFreeItemIds, ['free']);
  assert.deepEqual(result.pending, []);
  // 메시지에는 배송비 그룹이 한 번씩만 확정 금액으로 들어간다.
  const applied = applyShippingConfirmations(groups, result.items, result.confirmations);
  const built = buildPurchaseMessage({ purpose: '합성', requestId: 'REQ-AUTO-1', items: result.items, shippingGroups: applied });
  assert.equal(built.ok, true);
  assert.deepEqual([built.message.totals.shippingConfirmed, built.message.totals.shippingConfirmedGroups, built.message.totals.shippingUnconfirmedGroups], [9000, 4, 0]);
  assert.ok(built.text.includes('배송: 무료'));
});

test('a user confirmation always wins, and a stale user confirmation is not replaced', () => {
  const groups = [group('g1'), group('g2')];
  const items = [item('a', { shippingGroupId: 'g1' }), item('b', { shippingGroupId: 'g2' })];
  const user = confirmShippingFee(groups, items, [], { groupId: 'g1', fee: 2500, confirmedAt: AT });
  let result = deriveCartShipping(groups, items, user.confirmations);
  assert.deepEqual(statusOf(groups, result), { g1: ['confirmed', 2500], g2: ['confirmed', 3000] });
  assert.deepEqual(result.autoGroupIds, ['g2']);
  // 사용자가 확정한 뒤 수량이 바뀌면 다시 확인해야 하며, 자동 값으로 덮지 않는다.
  const changed = items.map((i) => (i.id === 'a' ? { ...i, quantity: 2, calculatedAmount: 8000 } : i));
  result = deriveCartShipping(groups, changed, user.confirmations);
  assert.equal(statusOf(groups, result).g1[0], 'stale');
  assert.deepEqual(result.pending, [{ groupId: 'g1', itemIds: ['a'], reason: 'user-recheck' }]);
});

test('auto fees follow selection, quantity and budget changes because they are derived each time', () => {
  const groups = [group('g', { displayedFee: 3000, expectedFee: null, freeShippingThreshold: 10000 })];
  let items = [item('a', { shippingGroupId: 'g' }), item('b', { shippingGroupId: 'g' })];
  assert.deepEqual(statusOf(groups, deriveCartShipping(groups, items, [])).g, ['confirmed', 3000]);
  items = items.map((i) => (i.id === 'a' ? { ...i, quantity: 2, calculatedAmount: 8000 } : i));
  assert.deepEqual(statusOf(groups, deriveCartShipping(groups, items, [])).g, ['confirmed', 0]);
  const budgeted = assignBudget(items, ['a', 'b'], { id: 'b-a', name: '학교운영비' });
  assert.equal(budgeted.ok, true);
  const result = deriveCartShipping(groups, budgeted.items, []);
  assert.deepEqual(statusOf(groups, result).g, ['confirmed', 0]);
  // 묶음의 일부를 빼면 표시 금액을 자동 확정하지 않는다(2026-11-25 결정).
  items = items.map((i) => (i.id === 'b' ? { ...i, selected: false } : i));
  const partial = deriveCartShipping(groups, items, []);
  assert.deepEqual(statusOf(groups, partial).g, ['unconfirmed', null]);
  assert.deepEqual(partial.pending, [{ groupId: 'g', itemIds: ['a'], reason: 'partial-group' }]);
});

test('a single budget is charged automatically; several budgets still need a decision', () => {
  const groups = [group('g')];
  const one = [item('a', { shippingGroupId: 'g', budgetId: 'b-a', budgetName: '학교운영비' }), item('b', { shippingGroupId: 'g', budgetId: 'b-a', budgetName: '학교운영비' })];
  const result = deriveCartShipping(groups, one, []);
  assert.equal(result.confirmations[0].budgetId, 'b-a');
  const two = [one[0], { ...one[1], budgetId: 'b-b', budgetName: '교육활동비' }];
  const mixed = deriveCartShipping(groups, two, []);
  assert.equal(statusOf(groups, mixed).g[0], 'needs-budget');
  assert.deepEqual(mixed.pending, [{ groupId: 'g', itemIds: ['a', 'b'], reason: 'needs-budget' }]);
});

test('nothing is guessed when the cart did not show a usable fee', () => {
  const groups = [
    group('no-fee', { displayedFee: null, expectedFee: null }),
    group('cond-unknown', { displayedFee: 3000, expectedFee: null, freeShippingThreshold: 100000 }),
  ];
  const items = [
    item('n', { shippingGroupId: 'no-fee' }),
    item('c', { shippingGroupId: 'cond-unknown', calculatedAmount: null, discountedUnitPrice: null }),
    item('x'),
    item('unsel', { selected: false }),
  ];
  const result = deriveCartShipping(groups, items, []);
  assert.deepEqual(result.confirmations, []);
  assert.deepEqual(result.pending, [
    { groupId: 'no-fee', itemIds: ['n'], reason: 'no-fee' },
    { groupId: 'cond-unknown', itemIds: ['c'], reason: 'amount-unknown' },
    { groupId: null, itemIds: ['x'], reason: 'no-shipping-info' },
  ]);
  assert.equal(result.items.find((i) => i.id === 'x').shippingFeeConfirmed, false);
});

test('manual groups are never filled automatically; they wait for the user', () => {
  const created = createManualShippingGroup([], [item('a')], { key: 'k', itemIds: ['a'] });
  const result = deriveCartShipping(created.groups, created.items, []);
  assert.deepEqual(result.confirmations, []);
  assert.deepEqual(result.pending, [{ groupId: 'manual-ship:k', itemIds: ['a'], reason: 'no-fee' }]);
});

test('inputs are not mutated and user confirmations are returned unchanged', () => {
  const groups = [group('g1'), group('g2')];
  const items = [item('a', { shippingGroupId: 'g1' }), item('b', { shippingGroupId: 'g2' }), item('f', { shippingType: 'free', displayedShippingFee: 0 })];
  const user = confirmShippingFee(groups, items, [], { groupId: 'g1', fee: 2500, confirmedAt: AT }).confirmations;
  const snapshot = JSON.stringify([groups, items, user]);
  const result = deriveCartShipping(groups, items, user);
  assert.equal(JSON.stringify([groups, items, user]), snapshot);
  assert.deepEqual(result.confirmations[0], user[0]);
  assert.equal(result.userConfirmations, user);
});

test('a free-shipping condition with no displayed fee is free only while the condition is met', () => {
  const groups = [group('g', { displayedFee: null, expectedFee: null, freeShippingThreshold: 5000 })];
  let items = [item('a', { shippingGroupId: 'g', quantity: 2, calculatedAmount: 8000 })];
  assert.deepEqual(statusOf(groups, deriveCartShipping(groups, items, [])).g, ['confirmed', 0]);
  items = [item('a', { shippingGroupId: 'g', quantity: 1, calculatedAmount: 4000 })];
  const result = deriveCartShipping(groups, items, []);
  assert.deepEqual(result.pending, [{ groupId: 'g', itemIds: ['a'], reason: 'no-fee' }]);
});
