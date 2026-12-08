// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyConfirmations, shippingTargets } from '../../../src/domain/approval/confirmations.ts';
import { evaluateExportSelection } from '../../../src/domain/approval/review.ts';
import { buildEdufineItems } from '../../../src/export/edufine-items.ts';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';
import { createManualItem } from '../../../src/domain/purchase/item.ts';

const item = (id, over = {}) => ({ ...createManualItem('gmarket', `합성 ${id}`), id, seller: '합성상사', quantity: 2, discountedUnitPrice: 500, calculatedAmount: 1000, ...over });
const group = { id: 'g1', shop: 'gmarket', seller: '합성묶음', itemIds: ['c'], displayedFee: 2500, freeShippingThreshold: null, expectedFee: null, confirmedFee: null, confirmedAt: null, budgetId: null };
function received() {
  const built = buildPurchaseMessage({
    purpose: '합성 구입', requestId: 'R-1', shippingGroups: [group],
    items: [item('a'), item('b', { quantity: null, calculatedAmount: null, discountedUnitPrice: null }), item('c', { seller: '합성묶음', shippingGroupId: 'g1' }), item('d', { seller: null })],
  });
  assert.ok(built.ok);
  return built.message;
}
const edufine = message => {
  const versions = [{ versionId: 'v', requestId: 'R-1', status: 'new', message, receivedAt: '2026-12-08T00:00:00Z' }];
  return buildEdufineItems(evaluateExportSelection(versions, [{ versionId: 'v', itemNumbers: [1, 2, 3, 4] }]), versions);
};

test('배송비 확인 단위는 배송 그룹과 같은 업체 묶음이고, 업체를 모르면 품목마다 둔다', () => {
  assert.deepEqual(shippingTargets(received()).map(t => [t.groupLabel, t.seller, t.itemNumbers, t.received, t.receivedConfirmed]), [
    ['G1', '합성묶음', [3], 2500, false], [null, '합성상사', [1, 2], null, false], [null, null, [4], null, false],
  ]);
});

test('요청자가 아무것도 확인하지 않아도 담당자 확인만으로 에듀파인 자료를 만들고, 업체 배송비는 한 번만 센다', () => {
  const message = received();
  const before = structuredClone(message);
  assert.equal(edufine(message).ok, false);
  const [bundle, seller, unknown] = shippingTargets(message);
  const confirmations = {
    items: [1, 3, 4].map(itemNumber => ({ versionId: 'v', itemNumber, quantity: 2, amount: 1000 })).concat({ versionId: 'v', itemNumber: 2, quantity: 3, amount: 1000 }),
    shipping: [{ versionId: 'v', key: bundle.key, fee: 2500 }, { versionId: 'v', key: seller.key, fee: 3000 }, { versionId: 'v', key: unknown.key, fee: 0 }],
  };
  const result = edufine(applyConfirmations(message, 'v', confirmations));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.rows.filter(r => r.kind === 'shipping').map(r => [r.spec, r.amount]), [['합성묶음', 2500], ['합성상사', 3000]]);
  assert.equal(result.total, 4000 + 5500);
  // 나누어떨어지지 않는 금액은 1식이 된다.
  assert.deepEqual([result.rows[1].quantity, result.rows[1].unit, result.rows[1].spec], [1, '식', '3개']);
  assert.deepEqual(message, before, '받은 해석 결과는 바꾸지 않는다');
});

test('하나라도 남으면 계속 막고, 다른 요청이나 잘못된 값의 확인은 쓰지 않는다', () => {
  const message = received();
  const bad = applyConfirmations(message, 'v', { items: [{ versionId: 'other', itemNumber: 1, quantity: 2, amount: 1000 }, { versionId: 'v', itemNumber: 1, quantity: 0, amount: -1 }], shipping: [{ versionId: 'v', key: 'group:G1', fee: 1.5 }] });
  assert.equal(bad, message);
  const partial = applyConfirmations(message, 'v', { items: [{ versionId: 'v', itemNumber: 1, quantity: 2, amount: 1000 }], shipping: [] });
  assert.equal(partial.budgets[0].items[0].amount.status, 'confirmed');
  assert.equal(partial.budgets[0].items[2].amount.status, 'unconfirmed');
  assert.equal(edufine(partial).ok, false);
});
