// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_LINK_STATE, compareCart, linkCartItem, unlinkCartItem,
} from '../../../src/domain/approval/cart-comparison.ts';

const C = (value) => ({ value, status: 'confirmed' });
const U = (value) => ({ value, status: 'unconfirmed' });
const UNKNOWN = { value: null, status: 'unknown' };

function msg(number, overrides = {}) {
  return {
    number, productName: `합성 연필 ${number}`, shop: 'gmarket', seller: '합성상사', option: null,
    productUrl: `https://item.gmarket.co.kr/Item?goodscode=10${number}`, quantity: 2, unit: '개',
    unitPrice: C(500), amount: C(1000), shipping: { kind: 'group', groupLabel: 'G1' },
    ...overrides,
  };
}
function row(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName: `합성 연필 ${id}`, option: null,
    productUrl: null, quantity: 2, unit: '개', selected: true, originalUnitPrice: null, discountedUnitPrice: 500,
    displayedOriginalAmount: null, displayedPayableAmount: 1000, discountAmount: null, calculatedAmount: 1000,
    priceSource: 'line-total', priceVerified: true, shippingGroupId: null, displayedShippingFee: null, shippingType: 'unknown',
    freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: null, budgetName: null, purpose: null,
    parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [], userVerified: false,
    ...overrides,
  };
}
const cart = (items, shippingGroups = []) => ({ items, shippingGroups, sellerSubtotals: [], warnings: [] });
const byNumber = (result, number) => result.items.find((i) => i.itemNumber === number);

test('a unique product id match is linked automatically and values are compared', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1), msg(2)],
    cart: cart([
      row('r1', { productId: '101' }),
      row('r2', { productId: '102', quantity: 3, discountedUnitPrice: 450, calculatedAmount: 1350 }),
    ]),
  });
  const one = byNumber(result, 1);
  assert.deepEqual([one.status, one.linkedBy, one.cartItemId], ['match', 'product-id', 'r1']);
  const two = byNumber(result, 2);
  assert.deepEqual([two.status, two.cartItemId], ['different', 'r2']);
  assert.deepEqual(two.quantity, { original: 2, current: 3, status: 'changed' });
  assert.deepEqual(two.unitPrice, { original: C(500), current: C(450), status: 'changed' });
  assert.deepEqual(two.amount, { original: C(1000), current: C(1350), status: 'changed' });
  assert.deepEqual(result.unmatchedCartItemIds, []);
  assert.deepEqual(result.counts, { match: 1, different: 1, unverified: 0, 'needs-link': 0, 'not-found': 0 });
});

test('a normalized detail URL matches when there is no product id', () => {
  const result = compareCart({
    shop: 'iscreammall',
    messageItems: [msg(1, { shop: 'iscreammall', productUrl: 'https://Mall.Example.test/goods/view?no=7#top' })],
    cart: cart([row('r1', { shop: 'iscreammall', productUrl: 'https://mall.example.test/goods/view?no=7' })]),
  });
  assert.deepEqual([byNumber(result, 1).status, byNumber(result, 1).linkedBy], ['match', 'url']);
});

test('seller or option conflicts and multiple candidates are never confirmed automatically', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1, { option: '빨강' }), msg(2), msg(3, { seller: '합성상사' })],
    cart: cart([
      row('r1', { productId: '101', option: '파랑' }),
      row('r2a', { productId: '102' }), row('r2b', { productId: '102', option: '검정' }),
      row('r3', { productId: '103', seller: '다른상사' }),
    ]),
  });
  const one = byNumber(result, 1);
  assert.deepEqual([one.status, one.cartItemId, one.candidates[0].conflicts], ['needs-link', null, ['option']]);
  // 값 비교는 연결 전이므로 현재 값이 없다.
  assert.deepEqual(one.quantity, { original: 2, current: null, status: 'unknown' });
  const two = byNumber(result, 2);
  assert.equal(two.status, 'needs-link');
  assert.deepEqual(two.candidates.map((c) => c.cartItemId).sort(), ['r2a', 'r2b']);
  const three = byNumber(result, 3);
  assert.deepEqual([three.status, three.candidates[0].conflicts], ['needs-link', ['seller']]);
});

test('name similarity only proposes candidates', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1, { productName: '합성 지우개 대형', productUrl: null })],
    cart: cart([row('r1', { productName: '합성 지우개 대형 10개입' }), row('r2', { productName: '전혀 다른 공책' })]),
  });
  const one = byNumber(result, 1);
  assert.deepEqual([one.status, one.cartItemId], ['needs-link', null]);
  assert.deepEqual(one.candidates.map((c) => [c.cartItemId, c.reason]), [['r1', 'name']]);
  assert.deepEqual(result.unmatchedCartItemIds, ['r1', 'r2']);
});

test('a partial copy reports items outside the copied range as not found', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1), msg(2, { productName: '합성 자', productUrl: null })],
    cart: cart([row('r1', { productId: '101' })]),
  });
  assert.equal(byNumber(result, 1).status, 'match');
  assert.deepEqual([byNumber(result, 2).status, byNumber(result, 2).candidates], ['not-found', []]);
});

test('unknown prices stay unknown instead of becoming zero', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1, { unitPrice: UNKNOWN, amount: UNKNOWN }), msg(2)],
    cart: cart([
      row('r1', { productId: '101' }),
      row('r2', { productId: '102', discountedUnitPrice: null, calculatedAmount: null, quantity: null, priceVerified: false }),
    ]),
  });
  const one = byNumber(result, 1);
  assert.equal(one.status, 'unverified');
  assert.deepEqual(one.unitPrice, { original: UNKNOWN, current: C(500), status: 'unknown' });
  const two = byNumber(result, 2);
  assert.equal(two.status, 'unverified');
  assert.deepEqual(two.unitPrice.current, UNKNOWN);
  assert.deepEqual(two.quantity, { original: 2, current: null, status: 'unknown' });
  // 확인 전 값은 값은 비교하되 상태는 확인 전으로 남는다.
  const unverifiedPrice = compareCart({
    shop: 'gmarket', messageItems: [msg(1, { unitPrice: U(500) })],
    cart: cart([row('r1', { productId: '101', priceVerified: false })]),
  });
  assert.deepEqual(byNumber(unverifiedPrice, 1).unitPrice, { original: U(500), current: U(500), status: 'same' });
});

test('one cart row is never auto-assigned to two items', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1), msg(2, { productUrl: 'https://item.gmarket.co.kr/Item?goodscode=101' })],
    cart: cart([row('r1', { productId: '101' })]),
  });
  assert.deepEqual(result.items.map((i) => [i.status, i.cartItemId]), [['needs-link', null], ['needs-link', null]]);
  assert.deepEqual(result.unmatchedCartItemIds, ['r1']);
});

test('manual links and unlinks are pure and respected by the comparison', () => {
  const input = {
    shop: 'gmarket',
    messageItems: [msg(1), msg(2, { productUrl: 'https://item.gmarket.co.kr/Item?goodscode=101' })],
    cart: cart([row('r1', { productId: '101' }), row('r9', { productName: '합성 기타' })]),
  };
  let state = linkCartItem(EMPTY_LINK_STATE, 2, 'r1');
  assert.deepEqual(EMPTY_LINK_STATE, { links: [], detached: [] });
  assert.throws(() => linkCartItem(state, 1, 'r1'), RangeError);
  let result = compareCart({ ...input, linkState: state });
  assert.deepEqual([byNumber(result, 2).status, byNumber(result, 2).linkedBy, byNumber(result, 2).cartItemId], ['match', 'manual', 'r1']);
  // 수동으로 잡힌 행은 다른 품목의 자동 후보로 쓰지 않는다.
  assert.deepEqual([byNumber(result, 1).status, byNumber(result, 1).candidates[0].takenBy], ['needs-link', 2]);
  assert.deepEqual(result.unmatchedCartItemIds, ['r9']);

  state = linkCartItem(state, 2, 'r9');
  assert.deepEqual(state.links, [{ itemNumber: 2, cartItemId: 'r9' }]);
  result = compareCart({ ...input, linkState: state });
  assert.deepEqual([byNumber(result, 1).status, byNumber(result, 1).linkedBy], ['match', 'product-id']);

  // 해제하면 자동 연결도 하지 않는다.
  state = unlinkCartItem(unlinkCartItem(state, 2), 1);
  assert.deepEqual(state, { links: [], detached: [2, 1] });
  result = compareCart({ ...input, linkState: state });
  assert.deepEqual(result.items.map((i) => i.status), ['needs-link', 'needs-link']);
  assert.deepEqual(byNumber(result, 1).candidates.map((c) => c.cartItemId), ['r1']);
  // 다시 연결하면 detached에서 빠진다.
  assert.deepEqual(linkCartItem(state, 1, 'r1').detached, [2]);
});

test('invalid external link states are reported and not used', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1), msg(2)],
    cart: cart([row('r1', { productId: '101' }), row('r2', { productId: '102' })]),
    linkState: { links: [{ itemNumber: 1, cartItemId: 'r2' }, { itemNumber: 2, cartItemId: 'r2' }, { itemNumber: 9, cartItemId: 'r1' }, { itemNumber: 1, cartItemId: 'zz' }], detached: [] },
  });
  assert.deepEqual(result.issues.map((i) => i.code).sort(), ['link-duplicate-cart-item', 'link-unknown-cart-item', 'link-unknown-item']);
  assert.ok(result.items.every((i) => i.linkedBy !== 'manual'));
});

test('other-shop items and rows are left out of the comparison', () => {
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1), msg(2, { shop: 'yes24' })],
    cart: cart([row('r1', { productId: '101' }), row('y1', { shop: 'yes24' })]),
  });
  assert.deepEqual(result.items.map((i) => i.itemNumber), [1]);
  assert.deepEqual(result.otherShopItemNumbers, [2]);
  assert.deepEqual(result.ignoredCartItemIds, ['y1']);
});

test('bundle shipping is compared only for a safe one-to-one group and never summed', () => {
  const groups = [
    { label: 'G1', seller: '합성상사', fee: C(3000), budgetId: null, budgetName: null, itemNumbers: [1, 2] },
    { label: 'G2', seller: '합성상사', fee: U(2500), budgetId: null, budgetName: null, itemNumbers: [3] },
    { label: 'G3', seller: '합성상사', fee: C(2500), budgetId: null, budgetName: null, itemNumbers: [4] },
  ];
  const cartGroups = [
    { id: 'cg1', shop: 'gmarket', seller: '합성상사', itemIds: ['r1', 'r2'], displayedFee: 3500, freeShippingThreshold: null, expectedFee: 3500, confirmedFee: null, confirmedAt: null, budgetId: null },
    { id: 'cg2', shop: 'gmarket', seller: '합성상사', itemIds: ['r3', 'r9'], displayedFee: 2500, freeShippingThreshold: null, expectedFee: 2500, confirmedFee: null, confirmedAt: null, budgetId: null },
  ];
  const result = compareCart({
    shop: 'gmarket',
    messageItems: [msg(1), msg(2), msg(3), msg(4)],
    messageShippingGroups: groups,
    cart: cart([
      row('r1', { productId: '101', shippingGroupId: 'cg1' }), row('r2', { productId: '102', shippingGroupId: 'cg1' }),
      row('r3', { productId: '103', shippingGroupId: 'cg2' }), row('r9', { productName: '합성 기타', shippingGroupId: 'cg2' }),
    ], cartGroups),
  });
  assert.deepEqual(result.shippingGroups, [
    { label: 'G1', status: 'changed', reason: null, cartGroupId: 'cg1', original: C(3000), current: U(3500) },
    { label: 'G2', status: 'not-comparable', reason: 'cart-group-has-other-items', cartGroupId: null, original: U(2500), current: null },
    { label: 'G3', status: 'not-comparable', reason: 'not-all-linked', cartGroupId: null, original: C(2500), current: null },
  ]);
  // 결과에는 배송비 합계 필드가 없다.
  assert.equal('shippingTotal' in result, false);
});

test('inputs are not mutated', () => {
  const input = {
    shop: 'gmarket', messageItems: [msg(1)], cart: cart([row('r1', { productId: '101' })]),
    linkState: { links: [{ itemNumber: 1, cartItemId: 'r1' }], detached: [] },
  };
  const snapshot = JSON.stringify(input);
  compareCart(input);
  linkCartItem(input.linkState, 1, 'r1');
  unlinkCartItem(input.linkState, 1);
  assert.equal(JSON.stringify(input), snapshot);
});
