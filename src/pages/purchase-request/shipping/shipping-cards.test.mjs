// 모든 품목·업체·예산은 합성 자료다. 배송비 확인 카드와 입력·확인 건수 계산을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmShippingFee, createManualShippingGroup, deferShipping, setFreeShippingConfirmed } from '../../../domain/shipping/index.ts';
import { splitItemByBudget } from '../../../domain/budget/index.ts';
import { createManualItem } from '../model.ts';
import { buildSteps, countPending } from '../inline/inline-state.ts';
import { buildShippingCards } from './shipping-cards.ts';

const base = (id, over = {}) => ({ ...createManualItem('gmarket', `합성 ${id}`), id, seller: '합성업체', quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, ...over });
const free = (id, over = {}) => base(id, { shippingType: 'free', displayedShippingFee: 0, ...over });
const group = (id, itemIds, over = {}) => ({ id, shop: 'gmarket', seller: '합성업체', itemIds, displayedFee: 3000, freeShippingThreshold: null, expectedFee: null, confirmedFee: null, confirmedAt: null, budgetId: null, ...over });
const AT = '2026-11-25T09:00:00.000Z';

test('가져온 묶음 카드는 표시값·무료 조건·담은 범위를 근거로 갖고 아무것도 확정하지 않는다', () => {
  const groups = [group('g', ['a', 'b', 'c'], { freeShippingThreshold: 50000 })];
  const items = [base('a', { shippingGroupId: 'g' }), base('b', { shippingGroupId: 'g', calculatedAmount: 2000 }), base('c', { shippingGroupId: 'g', selected: false })];
  const [card] = buildShippingCards(items, groups, [], []);
  assert.deepEqual([card.key, card.kind, card.status, card.reason, card.suggestedFee], ['g', 'group', 'pending', 'partial-group', 3000]);
  assert.deepEqual([card.bundleSize, card.includedCount, card.itemsTotal, card.unknownAmounts], [3, 2, 3000, 0]);
  assert.deepEqual([card.displayedFee, card.threshold, card.confirmedFee], [3000, 50000, null]);
  assert.deepEqual(card.itemNames, ['합성 a', '합성 b']);
});

test('확인·맡김·변경 후 재확인 상태를 구분한다', () => {
  const groups = [group('g', ['a'])];
  const items = [base('a', { shippingGroupId: 'g' })];
  const deferred = deferShipping(groups, items, [], [], 'g').deferrals;
  assert.equal(buildShippingCards(items, groups, [], deferred)[0].status, 'deferred');
  const confirmations = confirmShippingFee(groups, items, [], { groupId: 'g', fee: 3000, confirmedAt: AT }).confirmations;
  const [done] = buildShippingCards(items, groups, confirmations, []);
  assert.deepEqual([done.status, done.confirmedFee, done.reason], ['confirmed', 3000, null]);
  const [again] = buildShippingCards([{ ...items[0], quantity: 2 }], groups, confirmations, []);
  assert.deepEqual([again.status, again.reason, again.confirmedFee], ['pending', 'user-recheck', null]);
});

test('그룹 없는 무료배송은 같은 판매업체끼리 한 카드, 판매업체 미확인은 품목별 카드다', () => {
  const items = [free('a'), free('b'), free('c', { seller: null }), free('d', { seller: null }), free('e', { seller: '다른업체' }), base('x'), free('off', { selected: false })];
  const cards = buildShippingCards(items, [], [], []);
  assert.deepEqual(cards.map(card => [card.kind, card.itemIds]), [['free', ['a', 'b']], ['free', ['c']], ['free', ['d']], ['free', ['e']], ['none', ['x']]]);
  assert.equal(new Set(cards.map(card => card.key)).size, cards.length);
  assert.deepEqual(cards[0].pendingKeys, ['a', 'b']);
  const confirmed = setFreeShippingConfirmed(items, ['a'], true).items;
  const [partly] = buildShippingCards(confirmed, [], [], []);
  assert.deepEqual([partly.status, partly.pendingKeys, partly.confirmedItemIds], ['pending', ['b'], ['a']]);
  assert.equal(partly.itemStates.a, 'confirmed');
  const all = setFreeShippingConfirmed(items, ['a', 'b'], true).items;
  assert.equal(buildShippingCards(all, [], [], [])[0].status, 'confirmed');
});

test('배송 정보 없는 품목은 수동 그룹 입력 후보를 갖고, 분할 행은 직접 입력할 수 없다', () => {
  const items = [base('a'), base('b')];
  assert.deepEqual(buildShippingCards(items, [], [], [])[0].peerIds, ['a', 'b']);
  const split = splitItemByBudget([base('p', { quantity: 2, calculatedAmount: 2000, priceSource: 'user' })], 'p',
    [{ budget: { id: 'A', name: 'A' }, quantity: 1 }, { budget: { id: 'B', name: 'B' }, quantity: 1 }]);
  assert.equal(buildShippingCards(split.items, [], [], [])[0].canCreate, false);
  const manual = createManualShippingGroup([], items, { key: 'k', itemIds: ['a'] });
  const [card] = buildShippingCards(manual.items, manual.groups, [], []);
  assert.deepEqual([card.kind, card.manual, card.reason, card.suggestedFee], ['group', true, 'no-fee', null]);
});

test('입력 필요(예산)와 확인 전(금액·배송비), 담당자에게 맡김을 따로 센다', () => {
  const groups = [group('g', ['a', 'b'])];
  const items = [
    base('a', { shippingGroupId: 'g', budgetId: 'B', budgetName: '합성 예산', userVerified: true }),
    base('b', { shippingGroupId: 'g' }),
    free('f', { priceVerified: true, budgetId: 'B', budgetName: '합성 예산' }),
    base('off', { selected: false }),
  ];
  const counts = countPending(items, buildShippingCards(items, groups, [], []));
  assert.deepEqual([counts.itemCount, counts.budgetItemIds, counts.amountItemIds, counts.shippingKeys.length, counts.deferredKeys], [3, ['b'], ['b'], 2, []]);
  assert.deepEqual([counts.input, counts.unchecked, counts.deferred], [1, 3, 0]);
  const deferred = deferShipping(groups, items, [], [], 'g').deferrals;
  const after = countPending(items, buildShippingCards(items, groups, [], deferred));
  assert.deepEqual([after.unchecked, after.deferred, after.deferredKeys], [2, 1, ['g']]);
});

test('진행 단계는 4단계로 정렬되고 예산 입력과 금액·배송비 확인, 맡긴 곳을 함께 알린다', () => {
  const input = { hasAnalysis: false, draftCount: 0, itemCount: 4, selectedCount: 4, budgetPending: 0, amountPending: 1, shippingPending: 2, shippingDeferred: 0, canCopy: true };
  const mid = buildSteps(input);
  assert.deepEqual(mid.map(step => step.id), ['import', 'add', 'check', 'copy']);
  assert.deepEqual(mid.map(step => step.label), ['붙여넣기·분석', '확인하고 담기', '예산·금액·배송비 확인', '메시지 복사']);
  assert.deepEqual(mid.map(step => step.status), ['done', 'done', 'current', 'todo']);
  assert.match(mid[2].detail, /확인 전.*금액 1개.*배송비 2곳/);
  const done = buildSteps({ ...input, amountPending: 0, shippingPending: 0, shippingDeferred: 1 });
  assert.equal(done[2].status, 'done');
  assert.match(done[2].detail, /담당자에게 맡김 1곳/);
  const withBudget = buildSteps({ ...input, budgetPending: 2 });
  assert.equal(withBudget[2].status, 'current');
  assert.match(withBudget[2].detail, /입력 필요: 예산 2개/);
  assert.match(withBudget[2].detail, /확인 전: 금액 1개 · 배송비 2곳/);
});
