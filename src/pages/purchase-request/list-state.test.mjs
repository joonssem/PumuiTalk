// 담기에서 뺀 상품을 목록에 남기는 규칙과 합계 설명을 확인한다. 품목·업체는 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createManualItem } from './model.ts';
import { addButtonLabel, addNotice, partitionItems, planAdd, totalNote } from './list-state.ts';
import { buildShippingCards } from './shipping/shipping-cards.ts';
import { countPending } from './inline/inline-state.ts';
import { buildPurchaseMessage } from '../../messenger/index.ts';

const item = (id, over = {}) => ({ ...createManualItem('gmarket', `합성 ${id}`), id, seller: '합성업체', quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, ...over });
const group = (id, itemIds, over = {}) => ({ id, shop: 'gmarket', seller: '합성업체', itemIds, displayedFee: 3000, freeShippingThreshold: null, expectedFee: null, confirmedFee: null, confirmedAt: null, budgetId: null, ...over });
const drafts = [
  item('a', { shippingGroupId: 'g1' }),
  item('b', { shippingGroupId: 'g1', selected: false }),
  item('c', { shippingGroupId: 'g2', selected: false }),
  // 상품명이 없으면 선택돼 있어도 메시지에 담을 수 없다.
  item('d', { productName: ' ' }),
];
const groups = [group('g1', ['a', 'b']), group('g2', ['c']), group('unused', ['zzz'])];

test('담기는 뺀 품목도 선택 해제 상태로 남기고 관련 배송 그룹을 함께 가져온다', () => {
  const plan = planAdd(drafts, groups);
  assert.deepEqual(plan.items.map(entry => [entry.id, entry.selected]), [['a', true], ['b', false], ['c', false], ['d', false]]);
  assert.equal(plan.chosenCount, 1);
  assert.deepEqual(plan.excludedIds, ['b', 'c', 'd']);
  assert.deepEqual(plan.groups.map(entry => entry.id), ['g1', 'g2']);
  assert.equal(drafts[3].selected, true, '입력은 바꾸지 않는다');
});

test('남긴 품목은 배송비 확인 목록, 남은 건수, 메시지에 들어가지 않는다', () => {
  const plan = planAdd(drafts, groups);
  const before = buildShippingCards(drafts.filter(entry => entry.id === 'a'), [groups[0]], [], []);
  const after = buildShippingCards(plan.items, plan.groups, [], []);
  const brief = cards => cards.map(card => [card.key, card.itemIds, card.reason, card.suggestedFee]);
  assert.deepEqual(brief(after), brief(before));
  const pending = countPending(plan.items, after);
  assert.equal(pending.itemCount, 1);
  assert.deepEqual(pending.budgetItemIds, ['a']);
  const built = buildPurchaseMessage({ purpose: '', requestId: 'PT-synthetic', items: plan.items.filter(entry => entry.selected), shippingGroups: [] });
  assert.ok(built.ok);
  assert.doesNotMatch(built.text, /합성 [bc]/);
});

test('담는 수와 빼는 수를 버튼과 알림에 보인다', () => {
  assert.equal(addButtonLabel(6, 5, false), '선택한 품목 담기 (담는 6개 · 빼는 5개)');
  assert.equal(addButtonLabel(2, 0, true), '중복 후보 포함해 담기 (담는 2개 · 빼는 0개)');
  assert.match(addNotice(6, 5), /담는 6개 · 빼는 5개/);
  assert.match(addNotice(6, 5), /빼 둔 상품/);
  assert.equal(addNotice(2, 0), '2개 품목을 구매 목록에 추가했습니다.');
});

test('빼 둔 목록은 담을 때 뺀 품목 중 아직 선택하지 않은 것만이다', () => {
  const rows = [item('a'), item('b', { selected: false }), item('c', { selected: false }), item('d')];
  const split = partitionItems(rows, new Set(['b', 'd']));
  // 목록에서 직접 해제한 c는 제자리에 남고, 다시 선택한 d는 목록으로 돌아온다.
  assert.deepEqual(split.listed.map(entry => entry.id), ['a', 'c', 'd']);
  assert.deepEqual(split.aside.map(entry => entry.id), ['b']);
});

test('합계 설명은 남은 확인 상태를 따른다', () => {
  assert.equal(totalNote([]), '배송비 제외');
  assert.equal(totalNote([item('a', { userVerified: true }), item('b', { priceVerified: true })]), '배송비 제외 · 상품금액 확인 완료');
  assert.equal(totalNote([item('a'), item('b', { userVerified: true })]), '배송비 제외 · 확인 전 금액 1개 포함');
  assert.equal(totalNote([item('a', { calculatedAmount: null }), item('b')]), '배송비 제외 · 확인 전 금액 1개 포함 · 금액 미확인 1개 제외');
});
