// 모든 입력은 합성이다. 쿠폰 적용 전 기준으로 보낸 요청을 변동 없는 장바구니와 대조한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareCart, linkCartItem, EMPTY_LINK_STATE } from '../../../src/domain/approval/cart-comparison.ts';
import { applyPriceBasis } from '../../../src/domain/purchase/price-basis.ts';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';
import { analyzeCart } from '../../../src/parsers/index.ts';

const context = { importBatchId: 'cmp', importedAt: '2026-01-01T00:00:00Z' };
const cart = (quantity, price, sale) => analyzeCart([
  '합성상사으로 이동', '', '상품이미지', '구매할 상품 상세 정보', '상품명:', '합성 우드락',
  '상품수량', String(quantity), '상품 수 1 증가상품 수 1 감소', '쿠폰적용', `상품 금액 :${price}원`, `${sale}원`, '상품 삭제',
  '합성상사에서 담은 장바구니 상품 소계', '상품금액', `${price}원빼기`, '할인금액', '0원더하기',
  '배송비', '무료배송계산값은', '주문금액', `${sale}원`,
].join('\n'), context, 'gmarket').parsed;
const compare = (basis, current) => {
  const sent = applyPriceBasis(cart(2, '20,000', '18,000').items, basis).items;
  const { message } = buildPurchaseMessage({ purpose: '합성', requestId: 'PT-c', items: sent, shippingGroups: [] });
  const linkState = linkCartItem(EMPTY_LINK_STATE, 1, current.items[0].id);
  return compareCart({ shop: 'gmarket', messageItems: message.budgets[0].items, cart: current, linkState }).items[0];
};

test('적용 전·후 어느 기준으로 보냈든 가격이 그대로면 차이가 아니다', () => {
  const same = cart(2, '20,000', '18,000');
  for (const basis of ['before-coupon', 'after-coupon']) {
    const result = compare(basis, same);
    assert.deepEqual([result.status === 'different', result.unitPrice.status, result.amount.status], [false, 'same', 'same'], basis);
  }
  assert.deepEqual(compare('before-coupon', same).amount.current.value, 20000);
});

test('가격이 바뀌면 어느 기준이든 차이로 알린다', () => {
  const raised = cart(2, '22,000', '21,000');
  assert.equal(compare('before-coupon', raised).status, 'different');
  assert.equal(compare('after-coupon', raised).status, 'different');
});

test('적용 후 기준으로 보냈는데 쿠폰이 끝나 값이 오르면 차이로 알린다', () => {
  const expired = cart(2, '20,000', '20,000');
  const result = compare('after-coupon', expired);
  assert.deepEqual([result.status, result.amount.original.value, result.amount.current.value], ['different', 18000, 20000]);
});
