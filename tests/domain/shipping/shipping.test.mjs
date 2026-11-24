// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assignBudget, splitItemByBudget } from '../../../src/domain/budget/index.ts';
import {
  applyShippingConfirmations, clearShippingConfirmation, confirmShippingFee, reviewShippingGroups,
} from '../../../src/domain/shipping/index.ts';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '예스문구', productId: id, productName: `합성 ${id}`,
    option: null, productUrl: null, quantity: 2, unit: '개', selected: true, originalUnitPrice: null,
    discountedUnitPrice: 1000, displayedOriginalAmount: null, displayedPayableAmount: 2000, discountAmount: null,
    calculatedAmount: 2000, priceSource: 'line-total', priceVerified: true, shippingGroupId: 'g1',
    displayedShippingFee: 3000, shippingType: 'bundle', freeShippingThreshold: null, shippingFeeConfirmed: false,
    budgetId: 'b-a', budgetName: '학교운영비', purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't',
    warnings: [], sourceEvidence: [], userVerified: false, ...overrides,
  };
}
function group(id, overrides = {}) {
  return {
    id, shop: 'gmarket', seller: '예스문구', itemIds: [], displayedFee: 3000, freeShippingThreshold: null,
    expectedFee: 3000, confirmedFee: null, confirmedAt: null, budgetId: null, ...overrides,
  };
}
const AT = '2026-11-24T09:00:00.000Z';
const reviewOf = (groups, items, confirmations = []) => reviewShippingGroups(groups, items, confirmations).groups;
const confirm = (groups, items, confirmations, input) => {
  const result = confirmShippingFee(groups, items, confirmations, { confirmedAt: AT, ...input });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.confirmations;
};

test('review reports membership, selection integrity and keeps original fees', () => {
  const groups = [group('g1'), group('g2', { displayedFee: null, expectedFee: null }), group('g3')];
  const items = [
    item('i1'), item('i2', { selected: false }),
    item('i3', { shippingGroupId: 'g2' }),
    item('i4', { shippingGroupId: 'missing' }),
  ];
  const { groups: reviews, orphanItemIds } = reviewShippingGroups(groups, items, []);
  assert.deepEqual(orphanItemIds, ['i4']);
  const [g1, g2, g3] = reviews;
  assert.deepEqual([g1.selection, g1.memberItemIds, g1.selectedItemIds, g1.status], ['partial', ['i1', 'i2'], ['i1'], 'unconfirmed']);
  assert.ok(g1.reasons.some((r) => r.includes('일부 품목')));
  assert.deepEqual([g1.displayedFee, g1.expectedFee, g1.confirmedFee], [3000, 3000, null]);
  // 미확인(null)은 0원과 다르게 그대로 보존한다.
  assert.deepEqual([g2.displayedFee, g2.expectedFee, g2.selection], [null, null, 'all']);
  assert.deepEqual([g3.status, g3.selection], ['empty', 'none']);
  assert.deepEqual(groups[0], group('g1'));
});

test('confirming a single-budget group records the fee and that budget without touching display values', () => {
  const groups = [group('g1')];
  const items = [item('i1'), item('i2')];
  const confirmations = confirm(groups, items, [], { groupId: 'g1', fee: 3000 });
  assert.equal(confirmations.length, 1);
  assert.equal(confirmations[0].budgetId, 'b-a');
  const [review] = reviewOf(groups, items, confirmations);
  assert.deepEqual([review.status, review.confirmedFee, review.confirmedBudgetId], ['confirmed', 3000, 'b-a']);
  const [applied] = applyShippingConfirmations(groups, items, confirmations);
  assert.deepEqual(applied, { ...groups[0], confirmedFee: 3000, confirmedAt: AT, budgetId: 'b-a' });
});

test('0 won is a real confirmed value distinct from unconfirmed null', () => {
  const groups = [group('g1', { displayedFee: null, expectedFee: null })];
  const items = [item('i1')];
  const confirmations = confirm(groups, items, [], { groupId: 'g1', fee: 0 });
  const [applied] = applyShippingConfirmations(groups, items, confirmations);
  assert.equal(applied.confirmedFee, 0);
  assert.equal(applied.displayedFee, null);
  const [unconfirmed] = applyShippingConfirmations(groups, items, []);
  assert.equal(unconfirmed.confirmedFee, null);
  for (const fee of [-1, 1.5, null, Number.NaN, '3000']) {
    assert.equal(confirmShippingFee(groups, items, [], { groupId: 'g1', fee, confirmedAt: AT }).code, 'invalid-fee', String(fee));
  }
});

test('a paid group across budgets needs a burden budget before it can be confirmed', () => {
  const groups = [group('g1')];
  const items = [item('i1'), item('i2', { budgetId: 'b-b', budgetName: '교육활동비' })];
  assert.equal(reviewOf(groups, items)[0].status, 'needs-budget');
  const refused = confirmShippingFee(groups, items, [], { groupId: 'g1', fee: 3000, confirmedAt: AT });
  assert.deepEqual([refused.ok, refused.code], [false, 'budget-decision-required']);
  assert.equal(confirmShippingFee(groups, items, [], { groupId: 'g1', fee: 3000, budgetId: '  ', confirmedAt: AT }).code, 'invalid-budget');
  const decided = confirm(groups, items, [], { groupId: 'g1', fee: 3000, budgetId: 'b-b' });
  const [review] = reviewOf(groups, items, decided);
  assert.deepEqual([review.status, review.confirmedBudgetId, review.budgetIds], ['confirmed', 'b-b', ['b-a', 'b-b']]);
  // 무료로 확정하면 부담 예산이 필요 없다.
  const free = confirm(groups, items, [], { groupId: 'g1', fee: 0 });
  assert.equal(free[0].budgetId, null);
  // 예산이 하나와 미지정이 섞여도 부담 예산 결정이 필요하다.
  const mixed = [item('i1'), item('i2', { budgetId: null, budgetName: null })];
  assert.equal(reviewOf(groups, mixed)[0].status, 'needs-budget');
  assert.equal(confirmShippingFee(groups, mixed, [], { groupId: 'g1', fee: 3000, confirmedAt: AT }).code, 'budget-decision-required');
  // 표시·예상 금액이 0원으로 명시된 그룹은 여러 예산이어도 부담 예산 결정 대상이 아니다.
  const zero = [group('g1', { displayedFee: 0, expectedFee: 0 })];
  assert.equal(reviewOf(zero, items)[0].status, 'unconfirmed');
});

test('a budget split across budgets makes the group need a burden budget', () => {
  const groups = [group('g1')];
  const items = [item('i1', { quantity: 10, calculatedAmount: 10000, displayedPayableAmount: 10000 })];
  const split = splitItemByBudget(items, 'i1', [
    { budget: { id: 'b-a', name: '학교운영비' }, quantity: 4 },
    { budget: { id: 'b-b', name: '교육활동비' }, quantity: 6 },
  ]);
  assert.equal(split.ok, true);
  const [review] = reviewOf(groups, split.items);
  // 분할된 원본은 제외하고 분할 행으로 소속을 계산한다.
  assert.deepEqual(review.memberItemIds, split.splitItems.map((s) => s.id));
  assert.equal(review.status, 'needs-budget');
});

test('changing selection, quantity, budget or membership invalidates an earlier confirmation', () => {
  const groups = [group('g1')];
  const items = [item('i1'), item('i2')];
  const confirmations = confirm(groups, items, [], { groupId: 'g1', fee: 3000 });
  const variants = {
    selection: [item('i1'), item('i2', { selected: false })],
    quantity: [item('i1', { quantity: 5 }), item('i2')],
    budget: assignBudget(items, ['i1', 'i2'], { id: 'b-c', name: '방과후비' }).items,
    added: [...items, item('i3')],
    removed: [item('i1'), item('i2', { shippingGroupId: null })],
  };
  for (const [name, changed] of Object.entries(variants)) {
    const [review] = reviewOf(groups, changed, confirmations);
    assert.equal(review.status, 'stale', name);
    assert.equal(review.confirmedFee, null, name);
    const [applied] = applyShippingConfirmations(groups, changed, confirmations);
    assert.deepEqual([applied.confirmedFee, applied.confirmedAt, applied.budgetId], [null, null, null], name);
    assert.equal(applied.displayedFee, 3000, name);
  }
  // 내용이 같으면 순서가 바뀌어도 확정이 유지된다.
  assert.equal(reviewOf(groups, [items[1], items[0]], confirmations)[0].status, 'confirmed');
  // 다시 확인하면 새 기준으로 확정된다.
  const reconfirmed = confirm(groups, variants.quantity, confirmations, { groupId: 'g1', fee: 3000 });
  assert.equal(reconfirmed.length, 1);
  assert.equal(reviewOf(groups, variants.quantity, reconfirmed)[0].status, 'confirmed');
});

test('conditional free shipping and discounts are never confirmed automatically', () => {
  const groups = [group('g1', { displayedFee: 3000, expectedFee: null, freeShippingThreshold: 30000 })];
  const items = [item('i1', { calculatedAmount: 40000 })];
  const [review] = reviewOf(groups, items);
  assert.equal(review.status, 'unconfirmed');
  assert.equal(review.confirmedFee, null);
  assert.ok(review.reasons.some((r) => r.includes('30,000원 이상 무료')));
  assert.equal(applyShippingConfirmations(groups, items, [])[0].confirmedFee, null);
  // 사용자가 0원을 명시하면 그 값만 확정된다.
  const confirmations = confirm(groups, items, [], { groupId: 'g1', fee: 0 });
  assert.equal(applyShippingConfirmations(groups, items, confirmations)[0].confirmedFee, 0);
  assert.equal(applyShippingConfirmations(groups, items, confirmations)[0].freeShippingThreshold, 30000);
});

test('confirmation failures and clearing', () => {
  const groups = [group('g1')];
  const items = [item('i1', { selected: false })];
  assert.equal(confirmShippingFee(groups, items, [], { groupId: 'zz', fee: 0, confirmedAt: AT }).code, 'group-not-found');
  assert.equal(confirmShippingFee(groups, items, [], { groupId: 'g1', fee: 0, confirmedAt: AT }).code, 'no-selected-items');
  const selected = [item('i1')];
  const confirmations = confirm(groups, selected, [], { groupId: 'g1', fee: 3000 });
  assert.deepEqual(clearShippingConfirmation(confirmations, 'g1'), []);
  assert.equal(reviewOf(groups, selected, clearShippingConfirmation(confirmations, 'g1'))[0].status, 'unconfirmed');
});

test('applied groups feed the V1 message builder so only valid confirmations are counted once', () => {
  const groups = [group('g1'), group('g2', { seller: '하늘상사', displayedFee: 2500, expectedFee: 2500 })];
  const items = [item('i1'), item('i2'), item('i3', { shippingGroupId: 'g2' })];
  let confirmations = confirm(groups, items, [], { groupId: 'g1', fee: 3000 });
  confirmations = confirm(groups, items, confirmations, { groupId: 'g2', fee: 2500 });
  // g2 소속 품목의 수량이 바뀌어 g2 확정은 무효가 된다.
  const changed = [items[0], items[1], item('i3', { shippingGroupId: 'g2', quantity: 3 })];
  const built = buildPurchaseMessage({
    purpose: '합성', requestId: 'REQ-1', items: changed,
    shippingGroups: applyShippingConfirmations(groups, changed, confirmations),
  });
  assert.equal(built.ok, true);
  assert.equal(built.message.totals.shippingConfirmed, 3000);
  assert.equal(built.message.totals.shippingConfirmedGroups, 1);
  assert.equal(built.message.totals.shippingUnconfirmedGroups, 1);
  assert.deepEqual(built.message.shippingGroups.map((g) => g.fee), [
    { value: 3000, status: 'confirmed' }, { value: 2500, status: 'unconfirmed' },
  ]);
});
