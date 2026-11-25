// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignBudget, clearBudgetSplit, countableItems, shippingGroupsNeedingBudget, splitItemByBudget,
} from '../../../src/domain/budget/index.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '예스문구', productId: id, productName: `상품 ${id}`,
    option: null, productUrl: null, quantity: 10, unit: '개', selected: true,
    originalUnitPrice: 1200, discountedUnitPrice: 1000, displayedOriginalAmount: 12000,
    displayedPayableAmount: 10000, discountAmount: 2000, calculatedAmount: 10000, priceSource: 'line-total',
    priceVerified: true, shippingGroupId: null, displayedShippingFee: null, shippingType: 'unknown',
    freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: null, budgetName: null,
    purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [],
    userVerified: false,
    ...overrides,
  };
}
const A = { id: 'b-a', name: '학교운영비' };
const B = { id: 'b-b', name: '교육활동비' };
const C = { id: 'b-c', name: '방과후비' };
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);

test('assignBudget sets the budget on the selected items only and does not mutate input', () => {
  const items = [item('i1'), item('i2'), item('i3')];
  const snapshot = JSON.stringify(items);
  const result = assignBudget(items, ['i1', 'i3'], A);
  assert.equal(result.ok, true);
  assert.deepEqual(result.items.map((i) => [i.id, i.budgetId, i.budgetName]), [
    ['i1', 'b-a', '학교운영비'], ['i2', null, null], ['i3', 'b-a', '학교운영비'],
  ]);
  assert.equal(JSON.stringify(items), snapshot);
});

test('assignBudget is atomic and reports each failure with a code', () => {
  const items = [item('i1'), item('i2')];
  assert.equal(assignBudget(items, [], A).code, 'empty-selection');
  assert.equal(assignBudget(items, ['i1'], { id: '', name: 'x' }).code, 'invalid-budget');
  assert.equal(assignBudget(items, ['i1', 'i1'], A).code, 'duplicate-item');
  const missing = assignBudget(items, ['i1', 'zz'], A);
  assert.deepEqual([missing.ok, missing.code, missing.itemIds], [false, 'item-not-found', ['zz']]);
  const split = splitItemByBudget(items, 'i1', [{ budget: A, quantity: 4 }, { budget: B, quantity: 6 }]);
  const blocked = assignBudget(split.items, ['i1', 'i2'], C);
  assert.deepEqual([blocked.ok, blocked.code, blocked.itemIds], [false, 'already-split', ['i1']]);
});

test('splitItemByBudget keeps quantity and amount sums and references the original row', () => {
  const items = [item('i1', { shippingGroupId: 'g1', displayedShippingFee: 3000, shippingType: 'bundle' })];
  const result = splitItemByBudget(items, 'i1', [{ budget: A, quantity: 4 }, { budget: B, quantity: 6 }]);
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 3);
  assert.deepEqual(result.items[0], items[0]);
  assert.deepEqual(result.splitItems.map((s) => [s.parentItemId, s.budgetId, s.quantity, s.calculatedAmount]), [
    ['i1', 'b-a', 4, 4000], ['i1', 'b-b', 6, 6000],
  ]);
  assert.equal(sum(result.splitItems, 'quantity'), items[0].quantity);
  assert.equal(sum(result.splitItems, 'calculatedAmount'), items[0].calculatedAmount);
  assert.deepEqual(result.splitItems.map((s) => s.discountAmount), [800, 1200]);
  assert.ok(result.splitItems.every((s) => s.id !== 'i1' && s.shippingGroupId === 'g1'
    && s.shippingFeeConfirmed === false && s.userVerified === false && s.displayedPayableAmount === null));
  // 배송비 부담 예산은 확정하지 않고 결정이 필요한 그룹만 알린다.
  assert.deepEqual(result.shippingBudgetDecisionGroupIds, ['g1']);
});

test('split rows have unique ids and are counted instead of the original', () => {
  const items = [item('i1'), item('i2')];
  const result = splitItemByBudget(items, 'i1', [{ budget: A, quantity: 1 }, { budget: B, quantity: 9 }]);
  assert.equal(new Set(result.items.map((i) => i.id)).size, 4);
  const counted = countableItems(result.items);
  assert.deepEqual(counted.map((i) => i.id), ['i2', ...result.splitItems.map((s) => s.id)]);
  assert.equal(sum(counted.filter((i) => i.parentItemId === 'i1'), 'calculatedAmount'), 10000);
});

test('quantity and allocation validation fails without changing anything', () => {
  const items = [item('i1')];
  const check = (allocations, code) => {
    const result = splitItemByBudget(items, 'i1', allocations);
    assert.deepEqual([result.ok, result.code], [false, code], JSON.stringify(allocations));
  };
  check([{ budget: A, quantity: 4 }, { budget: B, quantity: 5 }], 'quantity-mismatch');
  check([{ budget: A, quantity: 6 }, { budget: B, quantity: 5 }], 'quantity-mismatch');
  check([{ budget: A, quantity: 10 }], 'invalid-allocation');
  check([{ budget: A, quantity: 0 }, { budget: B, quantity: 10 }], 'invalid-allocation');
  check([{ budget: A, quantity: 2.5 }, { budget: B, quantity: 7.5 }], 'invalid-allocation');
  check([{ budget: A, quantity: 4 }, { budget: A, quantity: 6 }], 'invalid-allocation');
  check([{ budget: A, quantity: 4 }, { budget: { id: 'x', name: '' }, quantity: 6 }], 'invalid-budget');
  assert.equal(splitItemByBudget(items, 'zz', []).code, 'item-not-found');
  assert.equal(splitItemByBudget([item('i1', { quantity: null })], 'i1',
    [{ budget: A, quantity: 1 }, { budget: B, quantity: 1 }]).code, 'quantity-unknown');
});

test('split rows and already split originals cannot be split again until cleared', () => {
  const first = splitItemByBudget([item('i1')], 'i1', [{ budget: A, quantity: 4 }, { budget: B, quantity: 6 }]);
  const again = splitItemByBudget(first.items, 'i1', [{ budget: A, quantity: 5 }, { budget: C, quantity: 5 }]);
  assert.equal(again.code, 'already-split');
  const child = first.splitItems[0].id;
  assert.equal(splitItemByBudget(first.items, child, [{ budget: A, quantity: 2 }, { budget: C, quantity: 2 }]).code, 'split-row');
  const cleared = clearBudgetSplit(first.items, 'i1');
  assert.deepEqual(cleared.items, [item('i1')]);
  assert.equal(splitItemByBudget(cleared.items, 'i1', [{ budget: A, quantity: 5 }, { budget: C, quantity: 5 }]).ok, true);
  assert.equal(clearBudgetSplit(cleared.items, 'i1').code, 'invalid-allocation');
  assert.equal(clearBudgetSplit(cleared.items, 'zz').code, 'item-not-found');
});

test('without a reliable unit price the amount is not allocated and confirmation is requested', () => {
  // 15,001원을 3개로 나눌 수 없어 단가가 없는 행. 임의로 반올림하지 않는다.
  const odd = item('i1', {
    quantity: 3, discountedUnitPrice: null, originalUnitPrice: null, displayedPayableAmount: 15001,
    calculatedAmount: null, discountAmount: null,
  });
  const allocations = [{ budget: A, quantity: 1 }, { budget: B, quantity: 2 }];
  const result = splitItemByBudget([odd], 'i1', allocations);
  assert.deepEqual([result.ok, result.code, result.needsConfirmation], [false, 'amount-unconfirmed', true]);

  const sumMismatch = splitItemByBudget([odd], 'i1', [
    { budget: A, quantity: 1, confirmedAmount: 5000 }, { budget: B, quantity: 2, confirmedAmount: 10000 },
  ]);
  assert.deepEqual([sumMismatch.code, sumMismatch.needsConfirmation], ['amount-mismatch', true]);

  const confirmed = splitItemByBudget([odd], 'i1', [
    { budget: A, quantity: 1, confirmedAmount: 5000 }, { budget: B, quantity: 2, confirmedAmount: 10001 },
  ]);
  assert.equal(confirmed.ok, true);
  assert.deepEqual(confirmed.splitItems.map((s) => [s.calculatedAmount, s.priceSource, s.priceVerified, s.discountedUnitPrice]), [
    [5000, 'user', false, null], [10001, 'user', false, null],
  ]);
  assert.equal(sum(confirmed.splitItems, 'calculatedAmount'), 15001);
});

test('an inconsistent unit and total, unknown price or missing total never gets allocated automatically', () => {
  const allocations = [{ budget: A, quantity: 5 }, { budget: B, quantity: 5 }];
  const conflicting = item('i1', { displayedPayableAmount: 9999 });
  assert.equal(splitItemByBudget([conflicting], 'i1', allocations).code, 'amount-unconfirmed');
  const unknown = item('i2', { priceSource: 'unknown' });
  assert.equal(splitItemByBudget([unknown], 'i2', allocations).code, 'amount-unconfirmed');
  const noTotal = item('i3', {
    discountedUnitPrice: null, displayedPayableAmount: null, calculatedAmount: null, priceSource: 'unknown',
  });
  const missing = splitItemByBudget([noTotal], 'i3', [
    { budget: A, quantity: 5, confirmedAmount: 1 }, { budget: B, quantity: 5, confirmedAmount: 2 },
  ]);
  assert.equal(missing.code, 'amount-unconfirmed');
  // 단가가 확정된 행에 단가와 다른 확인 금액을 주면 거부한다.
  const wrong = splitItemByBudget([item('i4')], 'i4', [
    { budget: A, quantity: 5, confirmedAmount: 4999 }, { budget: B, quantity: 5 },
  ]);
  assert.equal(wrong.code, 'amount-mismatch');
});

test('id collisions are rejected and a custom id factory is honored', () => {
  const items = [item('i1'), item('i1#budget-1')];
  const allocations = [{ budget: A, quantity: 5 }, { budget: B, quantity: 5 }];
  assert.equal(splitItemByBudget(items, 'i1', allocations).code, 'id-collision');
  const custom = splitItemByBudget([item('i1')], 'i1', allocations, { createId: (p, i) => `${p}-s${i}` });
  assert.deepEqual(custom.splitItems.map((s) => s.id), ['i1-s0', 'i1-s1']);
  assert.equal(splitItemByBudget([item('i1')], 'i1', allocations, { createId: () => 'same' }).code, 'id-collision');
});

test('shippingGroupsNeedingBudget flags groups whose rows carry different budgets', () => {
  const items = [
    item('i1', { shippingGroupId: 'g1', quantity: 10 }),
    item('i2', { shippingGroupId: 'g1' }),
    item('i3', { shippingGroupId: 'g2' }),
  ];
  const split = splitItemByBudget(items, 'i1', [{ budget: A, quantity: 4 }, { budget: B, quantity: 6 }]);
  const assigned = assignBudget(split.items, ['i2', 'i3'], A);
  assert.deepEqual(shippingGroupsNeedingBudget(assigned.items), [{ groupId: 'g1', budgetIds: ['b-a', 'b-b'] }]);
  // 담당자가 부담 예산을 지정한 그룹은 제외한다.
  assert.deepEqual(shippingGroupsNeedingBudget(assigned.items, [{ id: 'g1', budgetId: 'b-a' }]), []);
  assert.deepEqual(shippingGroupsNeedingBudget(items), []);
});

test('원본 상품금액이 없으면 분할 금액 입력 대신 원본 단가 확인을 안내한다', () => {
  const original = item('missing-total', { discountedUnitPrice: null, displayedPayableAmount: null, calculatedAmount: null, priceSource: 'unknown' });
  const allocations = [{ budget: A, quantity: 4 }, { budget: B, quantity: 6 }];
  for (const attempt of [allocations, allocations.map(row => ({ ...row, confirmedAmount: row.quantity * 1000 }))]) {
    const result = splitItemByBudget([original], original.id, attempt);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'amount-unconfirmed');
    assert.equal(result.needsConfirmation, undefined);
    assert.match(result.message, /구매 목록에서.*단가/);
  }
});
