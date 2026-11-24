// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { findPotentialDuplicates } from '../../../src/domain/purchase/duplicates.ts';

let seq = 0;
function item(overrides = {}) {
  seq += 1;
  return {
    id: `item-${seq}`, importBatchId: 'b', shop: 'gmarket', seller: '예스문구', productId: 'P1',
    productName: 'A4 복사용지 80g', option: '5권', productUrl: null, quantity: 1, unit: '개',
    selected: true, originalUnitPrice: null, discountedUnitPrice: 1000, displayedOriginalAmount: null,
    displayedPayableAmount: 1000, discountAmount: null, calculatedAmount: 1000, priceSource: 'unit',
    priceVerified: false, shippingGroupId: null, displayedShippingFee: null, shippingType: 'unknown',
    freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: null, budgetName: null,
    purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [],
    sourceEvidence: [], userVerified: false,
    ...overrides,
  };
}
const ids = (pairs) => pairs.map((p) => [p.existingItemId, p.incomingItemId]);

test('reports the same shop, seller, product ID and option', () => {
  const existing = item({ id: 'e1' });
  const incoming = item({ id: 'n1' });
  assert.deepEqual(ids(findPotentialDuplicates([existing], [incoming])), [['e1', 'n1']]);
});

test('falls back to the normalized product name when an ID is missing', () => {
  const existing = item({ id: 'e1', productId: null, productName: 'A4 복사용지 (80g)' });
  const incoming = item({ id: 'n1', productId: 'P9', productName: 'a4  복사용지 80G' });
  assert.deepEqual(ids(findPotentialDuplicates([existing], [incoming])), [['e1', 'n1']]);
  const other = item({ id: 'n2', productId: null, productName: 'A4 복사용지 75g' });
  assert.deepEqual(findPotentialDuplicates([existing], [other]), []);
});

test('different product IDs are different products even with the same name', () => {
  const existing = item({ id: 'e1', productId: 'P1' });
  const incoming = item({ id: 'n1', productId: 'P2' });
  assert.deepEqual(findPotentialDuplicates([existing], [incoming]), []);
});

test('a different shop, seller or option is not a duplicate', () => {
  const existing = item({ id: 'e1' });
  assert.deepEqual(findPotentialDuplicates([existing], [item({ shop: 'elevenst' })]), []);
  assert.deepEqual(findPotentialDuplicates([existing], [item({ seller: '다른상회' })]), []);
  assert.deepEqual(findPotentialDuplicates([existing], [item({ option: '10권' })]), []);
  assert.deepEqual(findPotentialDuplicates([existing], [item({ option: null })]), []);
});

test('options are compared after normalization and a missing seller is treated as unknown', () => {
  const existing = item({ id: 'e1', option: '규격: A4 / 5권' });
  const incoming = item({ id: 'n1', option: '규격 A4 5권', seller: null });
  assert.deepEqual(ids(findPotentialDuplicates([existing], [incoming])), [['e1', 'n1']]);
});

test('different budgets are not duplicates, but an unassigned budget is unknown', () => {
  const existing = item({ id: 'e1', budgetId: 'b-1', budgetName: '학교운영비' });
  assert.deepEqual(findPotentialDuplicates([existing], [item({ budgetId: 'b-2' })]), []);
  assert.deepEqual(ids(findPotentialDuplicates([existing], [item({ id: 'n1', budgetId: 'b-1' })])), [['e1', 'n1']]);
  assert.deepEqual(ids(findPotentialDuplicates([existing], [item({ id: 'n2', budgetId: null })])), [['e1', 'n2']]);
  const byName = item({ id: 'e2', budgetName: '학교 운영비' });
  assert.deepEqual(ids(findPotentialDuplicates([byName], [item({ id: 'n3', budgetName: '학교운영비' })])), [['e2', 'n3']]);
  assert.deepEqual(findPotentialDuplicates([byName], [item({ budgetName: '교육활동비' })]), []);
});

test('budget split rows are excluded from duplicate warnings on both sides', () => {
  const original = item({ id: 'orig', budgetId: null });
  const splitA = item({ id: 'split-a', parentItemId: 'orig', budgetId: 'b-1', quantity: 1 });
  const splitB = item({ id: 'split-b', parentItemId: 'orig', budgetId: 'b-2', quantity: 1 });
  assert.deepEqual(findPotentialDuplicates([original], [splitA, splitB]), []);
  assert.deepEqual(findPotentialDuplicates([splitA, splitB], [item({ id: 'n1' })]), []);
  // 원본 행은 여전히 새 품목과 비교된다.
  assert.deepEqual(ids(findPotentialDuplicates([original, splitA], [item({ id: 'n2' })])), [['orig', 'n2']]);
});

test('every matching pair is reported once, in incoming then existing order, without self-matches', () => {
  const e1 = item({ id: 'e1' });
  const e2 = item({ id: 'e2' });
  const n1 = item({ id: 'n1' });
  const n2 = item({ id: 'n2', productId: 'P2', productName: '다른 상품' });
  const n3 = item({ id: 'e1' });
  assert.deepEqual(ids(findPotentialDuplicates([e1, e2, e2], [n1, n2, n1, n3])), [
    ['e1', 'n1'], ['e2', 'n1'], ['e2', 'e1'],
  ]);
});

test('empty names without IDs never match and inputs are not mutated', () => {
  const blank = item({ id: 'e1', productId: null, productName: '  - ' });
  assert.deepEqual(findPotentialDuplicates([blank], [item({ id: 'n1', productId: null, productName: '' })]), []);
  const existing = [item({ id: 'e2' })];
  const incoming = [item({ id: 'n2' })];
  const snapshot = JSON.stringify([existing, incoming]);
  findPotentialDuplicates(existing, incoming);
  assert.equal(JSON.stringify([existing, incoming]), snapshot);
  assert.deepEqual(findPotentialDuplicates([], incoming), []);
  assert.deepEqual(findPotentialDuplicates(existing, []), []);
});
