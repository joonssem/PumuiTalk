// 합성 값만 사용한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createManualItem } from '../model.ts';
import { AUTO_ADD_LIMIT, batchSummaries, importFingerprint, planImport, sharedBudgetName } from './collect-state.ts';

const item = (id, over = {}) => ({ ...createManualItem('gmarket', `합성 ${id}`), id, importBatchId: 'b1', quantity: 1, calculatedAmount: 1000, ...over });
const many = (count, over) => Array.from({ length: count }, (_, index) => item(`p${index}`, over));

test('살 것이 15개까지면 바로 담고, 체크하지 않은 상품은 선택하지 않은 채 둔다', () => {
  assert.equal(planImport(many(1), false).mode, 'add');
  assert.equal(planImport(many(AUTO_ADD_LIMIT), false).mode, 'add');
  const mixed = planImport([...many(4), ...many(200, { selected: false })], false);
  assert.equal(mixed.mode, 'add');
  assert.equal(mixed.drafts.filter(entry => entry.selected).length, 4);
});

test('너무 많으면 모두 해제하고, 하나도 없거나 비슷한 품목이 있으면 고르게 한다', () => {
  const big = planImport(many(230), false);
  assert.deepEqual([big.mode, big.drafts.length, big.drafts.filter(entry => entry.selected).length], ['pick', 230, 0]);
  assert.equal(planImport(many(167, { selected: false }), false).mode, 'pick');
  const duplicate = planImport(many(2), true);
  assert.deepEqual([duplicate.mode, duplicate.drafts.every(entry => entry.selected)], ['pick', true]);
  assert.equal(planImport(many(1, { productName: ' ' }), false).mode, 'pick');
});

test('같은 장바구니는 같은 값이고 수량이나 체크가 바뀌면 다른 값이다', () => {
  const base = importFingerprint([item('a')]);
  assert.equal(importFingerprint([item('a', { id: 'x', importBatchId: 'b2' })]), base);
  assert.notEqual(importFingerprint([item('a', { quantity: 2 })]), base);
  assert.notEqual(importFingerprint([item('a', { selected: false })]), base);
});

test('묶음별 요약은 선택한 품목만 세고, 같은 예산일 때만 예산 이름을 돌려준다', () => {
  const list = [item('a', { productUrl: 'https://item.gmarket.co.kr/Item?goodscode=1' }), item('b', { selected: false }), item('c', { importBatchId: 'b2', shop: 'yes24', calculatedAmount: null })];
  assert.deepEqual(batchSummaries(list), [
    { key: 'b1', shop: 'gmarket', count: 1, amount: 1000, linked: 1 }, { key: 'b2', shop: 'yes24', count: 1, amount: 0, linked: 0 },
  ]);
  assert.equal(sharedBudgetName([item('a', { budgetName: '합성 예산' }), item('b', { budgetName: '합성 예산' })]), '합성 예산');
  assert.equal(sharedBudgetName([item('a', { budgetName: '합성 예산' }), item('b')]), '');
  assert.equal(sharedBudgetName([]), '');
});
