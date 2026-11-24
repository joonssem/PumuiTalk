// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { splitItemByBudget } from '../../../src/domain/budget/index.ts';
import {
  applyShippingConfirmations, confirmShippingFee, createManualShippingGroup, isManualShippingGroup,
  removeManualShippingGroup, reviewShippingGroups,
} from '../../../src/domain/shipping/index.ts';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '합성문구', productId: id, productName: `합성 ${id}`,
    option: null, productUrl: null, quantity: 2, unit: '개', selected: true, originalUnitPrice: null,
    discountedUnitPrice: 1000, displayedOriginalAmount: null, displayedPayableAmount: 2000, discountAmount: null,
    calculatedAmount: 2000, priceSource: 'line-total', priceVerified: true, shippingGroupId: null,
    displayedShippingFee: null, shippingType: 'unknown', freeShippingThreshold: null, shippingFeeConfirmed: false,
    budgetId: 'b-a', budgetName: '학교운영비', purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't',
    warnings: [], sourceEvidence: [], userVerified: false, ...overrides,
  };
}
const PARSED = {
  id: 'b-gmarket-ship-1', shop: 'gmarket', seller: '합성문구', itemIds: ['p1'], displayedFee: 3000, freeShippingThreshold: null,
  expectedFee: 3000, confirmedFee: null, confirmedAt: null, budgetId: null,
};
const AT = '2026-11-24T09:00:00.000Z';
const create = (groups, items, itemIds, key = 'k1') => createManualShippingGroup(groups, items, { key, itemIds });

test('a manual group links only the chosen items and guesses no fee or budget', () => {
  const items = [item('a'), item('b', { shippingType: 'free', displayedShippingFee: 0 }), item('c'), item('p1', { shippingGroupId: PARSED.id })];
  const result = create([PARSED], items, ['b', 'a']);
  assert.equal(result.ok, true);
  assert.deepEqual(result.group, {
    id: 'manual-ship:k1', shop: 'gmarket', seller: '합성문구', itemIds: ['b', 'a'], displayedFee: null, freeShippingThreshold: null,
    expectedFee: null, confirmedFee: null, confirmedAt: null, budgetId: null,
  });
  assert.deepEqual(result.groups, [PARSED, result.group]);
  assert.deepEqual(result.items.map((i) => [i.id, i.shippingGroupId]), [['a', 'manual-ship:k1'], ['b', 'manual-ship:k1'], ['c', null], ['p1', PARSED.id]]);
  // 소속 외 필드는 바꾸지 않는다.
  assert.deepEqual({ ...result.items[1], shippingGroupId: null }, items[1]);
  assert.equal(isManualShippingGroup(result.group), true);
  assert.equal(isManualShippingGroup(PARSED), false);
  // 확정 전에는 미확정으로 보이고 금액이 없다.
  const [review] = reviewShippingGroups([result.group], result.items).groups;
  assert.deepEqual([review.status, review.confirmedFee, review.displayedFee], ['unconfirmed', null, null]);
});

test('unsafe selections are refused with the offending item ids', () => {
  const items = [
    item('a'), item('b', { seller: '다른상사' }), item('c', { shop: 'elevenst' }), item('d', { shippingGroupId: PARSED.id }),
    item('e', { shippingGroupId: 'missing-group' }), item('n1', { seller: null }), item('n2', { seller: null }),
  ];
  const cases = [
    [[], 'no-items', undefined],
    [['a', 'a'], 'duplicate-item', ['a']],
    [['a', 'zz'], 'item-not-found', ['zz']],
    [['a', 'd'], 'already-grouped', ['d']],
    [['e'], 'already-grouped', ['e']],
    [['a', 'c'], 'mixed-shop', ['a', 'c']],
    [['a', 'b'], 'mixed-seller', ['a', 'b']],
    [['a', 'n1'], 'mixed-seller', ['a', 'n1']],
    [['n1', 'n2'], 'seller-unknown', ['n1', 'n2']],
  ];
  for (const [itemIds, code, ids] of cases) {
    const result = create([PARSED], items, itemIds);
    assert.deepEqual([result.ok, result.code], [false, code], JSON.stringify(itemIds));
    assert.deepEqual(result.itemIds, ids, JSON.stringify(itemIds));
  }
  // 업체를 모르는 품목 하나만은 묶을 수 있다.
  assert.equal(create([PARSED], items, ['n1']).ok, true);
});

test('split rows and split originals are refused', () => {
  const split = splitItemByBudget([item('s', { quantity: 4, calculatedAmount: 4000, displayedPayableAmount: 4000 })], 's', [
    { budget: { id: 'b-a', name: '학교운영비' }, quantity: 1 },
    { budget: { id: 'b-b', name: '교육활동비' }, quantity: 3 },
  ]);
  assert.equal(split.ok, true, JSON.stringify(split));
  const child = split.items.find((i) => i.parentItemId === 's');
  for (const id of ['s', child.id]) {
    const result = create([], split.items, [id]);
    assert.deepEqual([result.ok, result.code, result.itemIds], [false, 'split-item', [id]]);
  }
});

test('keys must be safe and unique', () => {
  const items = [item('a'), item('b')];
  for (const key of ['', 'a b', 'x'.repeat(65), '한글']) {
    assert.equal(create([], items, ['a'], key).code, 'invalid-key', key);
  }
  const first = create([], items, ['a']);
  assert.equal(create(first.groups, first.items, ['b']).code, 'group-exists');
});

test('a manual group is confirmed only through confirmShippingFee and reaches the message once', () => {
  const items = [item('a'), item('b', { budgetId: 'b-b', budgetName: '교육활동비' })];
  const created = create([], items, ['a', 'b']);
  // 여러 예산에 걸친 유료 배송비는 부담 예산을 정해야 한다.
  const blocked = confirmShippingFee(created.groups, created.items, [], { groupId: created.group.id, fee: 3000, confirmedAt: AT });
  assert.deepEqual([blocked.ok, blocked.code], [false, 'budget-decision-required']);
  const confirmed = confirmShippingFee(created.groups, created.items, [], { groupId: created.group.id, fee: 3000, budgetId: 'b-a', confirmedAt: AT });
  assert.equal(confirmed.ok, true);
  const applied = applyShippingConfirmations(created.groups, created.items, confirmed.confirmations);
  assert.deepEqual([applied[0].confirmedFee, applied[0].budgetId], [3000, 'b-a']);
  const built = buildPurchaseMessage({ purpose: '합성', requestId: 'REQ-M1', items: created.items, shippingGroups: applied });
  assert.equal(built.ok, true);
  assert.equal(built.message.shippingGroups.length, 1);
  assert.deepEqual([built.message.shippingGroups[0].itemNumbers, built.message.totals.shippingConfirmed], [[1, 2], 3000]);
  // 무료도 0원으로 명시해야 확정된다.
  const free = confirmShippingFee(created.groups, created.items, [], { groupId: created.group.id, fee: 0, confirmedAt: AT });
  assert.equal(free.ok, true);
});

test('removing a manual group unlinks its items and drops its confirmation; parser groups are kept', () => {
  const items = [item('a'), item('p1', { shippingGroupId: PARSED.id })];
  const created = create([PARSED], items, ['a']);
  const confirmations = confirmShippingFee(created.groups, created.items, [], { groupId: created.group.id, fee: 2500, confirmedAt: AT }).confirmations;
  const parsedConfirm = confirmShippingFee(created.groups, created.items, confirmations, { groupId: PARSED.id, fee: 3000, confirmedAt: AT }).confirmations;
  const removed = removeManualShippingGroup(created.groups, created.items, parsedConfirm, created.group.id);
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.groups, [PARSED]);
  assert.deepEqual(removed.items, items);
  assert.deepEqual(removed.confirmations.map((c) => c.groupId), [PARSED.id]);
  assert.deepEqual([removeManualShippingGroup(created.groups, created.items, [], PARSED.id).code], ['not-manual']);
  assert.deepEqual([removeManualShippingGroup(created.groups, created.items, [], 'manual-ship:none').code], ['group-not-found']);
});

test('removal also unlinks split rows created after grouping', () => {
  const created = create([], [item('s', { quantity: 4, calculatedAmount: 4000, displayedPayableAmount: 4000 })], ['s']);
  const split = splitItemByBudget(created.items, 's', [
    { budget: { id: 'b-a', name: '학교운영비' }, quantity: 1 },
    { budget: { id: 'b-b', name: '교육활동비' }, quantity: 3 },
  ]);
  assert.equal(split.ok, true, JSON.stringify(split));
  assert.ok(split.items.every((i) => i.shippingGroupId === created.group.id));
  const removed = removeManualShippingGroup(created.groups, split.items, [], created.group.id);
  assert.ok(removed.items.every((i) => i.shippingGroupId === null));
});

test('inputs are not mutated', () => {
  const items = [item('a'), item('b')];
  const groups = [PARSED];
  const snapshot = JSON.stringify([items, groups]);
  const created = create(groups, items, ['a', 'b']);
  const createdSnapshot = JSON.stringify(created);
  removeManualShippingGroup(created.groups, created.items, [], created.group.id);
  assert.equal(JSON.stringify([items, groups]), snapshot);
  assert.equal(JSON.stringify(created), createdSnapshot);
});
