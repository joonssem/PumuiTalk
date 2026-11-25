// 모든 입력은 합성 데이터이다. 장바구니 표시 배송비는 제안값이며 담는 사람이 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assignBudget, splitItemByBudget } from '../../../src/domain/budget/index.ts';
import {
  applyShippingConfirmations, clearShippingDeferral, confirmShippingFee, createManualShippingGroup, deferShipping,
  listShippingPending, setFreeShippingConfirmed,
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
const free = (id, overrides = {}) => item(id, { shippingType: 'free', displayedShippingFee: 0, ...overrides });
function group(id, overrides = {}) {
  return {
    id, shop: 'gmarket', seller: '합성문구', itemIds: [], displayedFee: 3000, freeShippingThreshold: null,
    expectedFee: 3000, confirmedFee: null, confirmedAt: null, budgetId: null, ...overrides,
  };
}
const AT = '2026-11-25T09:00:00.000Z';
const brief = (pending) => pending.map((p) => [p.key, p.reason, p.suggestedFee]);
const confirm = (groups, items, confirmations, groupId, fee, budgetId) => {
  const result = confirmShippingFee(groups, items, confirmations, { groupId, fee, budgetId, confirmedAt: AT });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.confirmations;
};
const message = (groups, items, confirmations) => {
  const built = buildPurchaseMessage({
    purpose: '합성', requestId: 'REQ-SHIP', items, shippingGroups: applyShippingConfirmations(groups, items, confirmations),
  });
  assert.equal(built.ok, true);
  return built;
};

test('장바구니 표시 배송비는 확정하지 않고 모든 곳을 제안값과 함께 확인 대상으로 낸다', () => {
  const groups = [
    group('paid'),
    group('zero', { displayedFee: 0, expectedFee: 0 }),
    group('cond-under', { expectedFee: null, freeShippingThreshold: 100000 }),
    group('cond-over', { expectedFee: null, freeShippingThreshold: 5000 }),
  ];
  const items = [
    item('p', { shippingGroupId: 'paid' }),
    item('z', { shippingGroupId: 'zero' }),
    item('u', { shippingGroupId: 'cond-under' }),
    item('o1', { shippingGroupId: 'cond-over' }), item('o2', { shippingGroupId: 'cond-over' }),
    free('f'),
    item('unsel', { selected: false }),
  ];
  const pending = listShippingPending(groups, items, []);
  assert.deepEqual(brief(pending), [
    ['paid', 'confirm', 3000], ['zero', 'confirm', 0], ['cond-under', 'conditional', 3000], ['cond-over', 'conditional', 0],
    ['f', 'confirm', 0],
  ]);
  assert.ok(pending.every((p) => p.deferred === false));
  assert.deepEqual(pending.at(-1), { key: 'f', groupId: null, itemIds: ['f'], reason: 'confirm', suggestedFee: 0, deferred: false });
  const built = message(groups, items.filter((i) => i.selected), []);
  assert.deepEqual([built.message.totals.shippingConfirmedGroups, built.message.totals.shippingUnconfirmedGroups], [0, 4]);
  assert.match(built.text, /3,000원 \(확인 전\)/);
  assert.match(built.text, /배송: 무료 \(확인 전\)/);
});

test('사람이 확인한 배송비만 확정되고, 이후 수량이 바뀌면 다시 확인한다', () => {
  const groups = [group('g')];
  const items = [item('a', { shippingGroupId: 'g' })];
  const confirmations = confirm(groups, items, [], 'g', 3000);
  assert.deepEqual(listShippingPending(groups, items, confirmations), []);
  assert.equal(message(groups, items, confirmations).message.totals.shippingConfirmed, 3000);
  const changed = [item('a', { shippingGroupId: 'g', quantity: 2, calculatedAmount: 8000 })];
  assert.deepEqual(brief(listShippingPending(groups, changed, confirmations)), [['g', 'user-recheck', 3000]]);
});

test('묶음 없는 무료배송은 사람이 확인해야 확정되고 해제할 수 있다', () => {
  const items = [free('a'), free('b'), item('x')];
  const done = setFreeShippingConfirmed(items, ['a', 'b'], true);
  assert.equal(done.ok, true);
  assert.deepEqual(done.items.map((i) => i.shippingFeeConfirmed), [true, true, false]);
  assert.deepEqual(brief(listShippingPending([], done.items, [])), [['x', 'no-shipping-info', null]]);
  assert.equal(items[0].shippingFeeConfirmed, false);
  const undone = setFreeShippingConfirmed(done.items, ['a'], false);
  assert.deepEqual(undone.items.map((i) => i.shippingFeeConfirmed), [false, true, false]);
  assert.equal(setFreeShippingConfirmed(items, [], true).code, 'no-items');
  assert.equal(setFreeShippingConfirmed(items, ['zz'], true).code, 'item-not-found');
  assert.equal(setFreeShippingConfirmed(items, ['a', 'x'], true).code, 'not-free');
  assert.equal(setFreeShippingConfirmed([free('g', { shippingGroupId: 'gg' })], ['g'], true).code, 'not-free');
});

test('모르면 담당자에게 맡길 수 있고, 확정 합계에는 넣지 않으며 내용이 바뀌면 풀린다', () => {
  const groups = [group('g')];
  const items = [item('a', { shippingGroupId: 'g' }), free('f')];
  const first = deferShipping(groups, items, [], [], 'g');
  assert.equal(first.ok, true);
  const second = deferShipping(groups, items, [], first.deferrals, 'f');
  const pending = listShippingPending(groups, items, [], second.deferrals);
  assert.deepEqual(pending.map((p) => [p.key, p.reason, p.deferred]), [['g', 'confirm', true], ['f', 'confirm', true]]);
  assert.equal(message(groups, items, []).message.totals.shippingConfirmedGroups, 0);
  const changed = [item('a', { shippingGroupId: 'g', quantity: 3, calculatedAmount: 12000 }), free('f', { quantity: 2 })];
  assert.deepEqual(listShippingPending(groups, changed, [], second.deferrals).map((p) => p.deferred), [false, false]);
  const cleared = clearShippingDeferral(second.deferrals, 'g');
  assert.deepEqual(listShippingPending(groups, items, [], cleared).map((p) => p.deferred), [false, true]);
  // 다시 맡기면 기록이 중복되지 않는다. 확인할 것이 없는 대상은 거부한다.
  assert.equal(deferShipping(groups, items, [], second.deferrals, 'g').deferrals.length, 2);
  assert.equal(deferShipping(groups, items, confirm(groups, items, [], 'g', 3000), [], 'g').code, 'not-pending');
  assert.equal(deferShipping(groups, items, [], [], 'zz').code, 'not-pending');
});

test('묶음의 일부만 담으면 한 번에 확인하는 대상이 아니다', () => {
  const groups = [group('g', { itemIds: ['a', 'b'], expectedFee: null, freeShippingThreshold: 3000 })];
  assert.deepEqual(brief(listShippingPending(groups, [item('a', { shippingGroupId: 'g' })], [])), [['g', 'partial-group', 3000]]);
});

test('여러 예산에 걸친 유료 배송비는 부담 예산 선택이 필요하다', () => {
  const groups = [group('g')];
  const items = [item('a', { shippingGroupId: 'g' }), item('b', { shippingGroupId: 'g' })];
  const one = assignBudget(items, ['a', 'b'], { id: 'b-a', name: '합성 예산A' }).items;
  assert.equal(listShippingPending(groups, one, [])[0].reason, 'confirm');
  assert.equal(confirm(groups, one, [], 'g', 3000)[0].budgetId, 'b-a');
  const two = assignBudget(one, ['b'], { id: 'b-b', name: '합성 예산B' }).items;
  assert.deepEqual(brief(listShippingPending(groups, two, [])), [['g', 'needs-budget', 3000]]);
});

test('표시가 없거나 판단할 수 없는 배송비는 제안값 없이 낸다', () => {
  const groups = [
    group('no-fee', { displayedFee: null, expectedFee: null }),
    group('cond-unknown', { expectedFee: null, freeShippingThreshold: 100000 }),
  ];
  const manual = createManualShippingGroup(groups, [item('m')], { key: 'k', itemIds: ['m'] });
  const items = [
    item('n', { shippingGroupId: 'no-fee' }),
    item('c', { shippingGroupId: 'cond-unknown', calculatedAmount: null, discountedUnitPrice: null }),
    ...manual.items,
    item('x'),
    item('orphan', { shippingGroupId: 'gone' }),
  ];
  assert.deepEqual(brief(listShippingPending(manual.groups, items, [])), [
    ['no-fee', 'no-fee', null], ['cond-unknown', 'amount-unknown', null], ['manual-ship:k', 'no-fee', null],
    ['x', 'no-shipping-info', null], ['orphan', 'no-shipping-info', null],
  ]);
});

test('분할한 원본은 세지 않고, 입력은 바꾸지 않는다', () => {
  const groups = [group('g', { itemIds: ['a'] })];
  const split = splitItemByBudget([item('a', { shippingGroupId: 'g', quantity: 2, calculatedAmount: 8000, displayedPayableAmount: 8000 })], 'a',
    [{ budget: { id: 'b-a', name: 'A' }, quantity: 1 }, { budget: { id: 'b-a2', name: 'B' }, quantity: 1 }]);
  const snapshot = JSON.stringify([groups, split.items]);
  const [pending] = listShippingPending(groups, split.items, []);
  assert.deepEqual([pending.reason, pending.itemIds], ['needs-budget', split.splitItems.map((s) => s.id)]);
  assert.equal(JSON.stringify([groups, split.items]), snapshot);
});

test('무료 조건이 있는 묶음은 상품금액이 바뀌어도 다시 확인하고, 조건이 없으면 유지한다', () => {
  const groups = [group('cond', { expectedFee: null, freeShippingThreshold: 5000 }), group('plain')];
  const items = [item('a', { shippingGroupId: 'cond', calculatedAmount: 8000 }), item('b', { shippingGroupId: 'plain' })];
  const confirmations = confirm(groups, items, confirm(groups, items, [], 'cond', 0), 'plain', 3000);
  const deferred = deferShipping(groups, items, [], [], 'cond').deferrals;
  const cheaper = items.map((i) => ({ ...i, discountedUnitPrice: 1000, calculatedAmount: 1000 }));
  assert.deepEqual(brief(listShippingPending(groups, cheaper, confirmations)), [['cond', 'user-recheck', 3000]]);
  assert.equal(listShippingPending(groups, cheaper, [], deferred)[0].deferred, false);
});
