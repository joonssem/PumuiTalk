// 모든 입력은 합성이다. 실제 젠투 저장 본문은 별도 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPurchaseMessage, parsePurchaseMessage } from '../../src/messenger/index.ts';
import { checksum } from '../../src/messenger/format.ts';
import { buildItemTables } from '../../src/export/item-table.ts';

function row(id, overrides = {}) {
  return {
    id, importBatchId: 'synthetic', shop: 'gmarket', seller: '합성업체', productId: null,
    productName: '합성 물품', option: null, productUrl: null, quantity: 1, unit: '개', selected: true,
    originalUnitPrice: 1000, discountedUnitPrice: 1000, displayedOriginalAmount: 1000,
    displayedPayableAmount: 1000, discountAmount: 0, calculatedAmount: 1000, priceSource: 'unit',
    priceVerified: true, shippingGroupId: null, displayedShippingFee: null, shippingType: 'unknown',
    freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: 'budget', budgetName: '합성예산',
    purpose: null, parentItemId: null, importedAt: 'synthetic', parserVersion: 'test', warnings: [],
    sourceEvidence: [], userVerified: false, ...overrides,
  };
}
function build(items, shippingGroups = []) {
  const result = buildPurchaseMessage({ purpose: '합성 검사', requestId: 'TEST-UNGROUPED', items, shippingGroups });
  assert.equal(result.ok, true);
  return result;
}
function reseal(lines) {
  return [...lines, `[끝] 품목 1개 · 확인값 ${checksum(lines)}`].join('\n');
}

test('배송 그룹 없는 미확인 품목은 묶음 수와 구분해 메시지와 표에 알린다', () => {
  const result = build([row('a'), row('b')]);
  assert.equal(result.message.totals.shippingUnconfirmedGroups, 0);
  assert.equal(result.message.totals.shippingUnconfirmedItems, 2);
  assert.match(result.text, /배송비 묶음 미확인: 2개 품목/);
  assert.equal(result.message.totals.confirmedTotal, 2000);
  assert.deepEqual(result.message.shippingGroups, []);
  const parsed = parsePurchaseMessage(result.text);
  assert.equal(parsed.status, 'parsed');
  assert.deepEqual(parsed.message, result.message);
  const [table] = buildItemTables(parsed.message);
  assert.equal(table.unconfirmedShippingCount, 2);
  assert.equal(table.ready, false);
});

test('묶음은 한 번, 그룹 없는 확인 전 무료·유료와 확인 유료는 품목별로 알린다', () => {
  const result = build([
    row('a', { shippingGroupId: 'g' }), row('b', { shippingGroupId: 'g' }),
    row('c', { shippingType: 'free' }),
    row('d', { displayedShippingFee: 3000, shippingType: 'paid' }),
    row('e', { displayedShippingFee: 3000, shippingType: 'paid', shippingFeeConfirmed: true }),
    row('f', { shippingType: 'free', shippingFeeConfirmed: true }),
    row('orphan', { shippingGroupId: 'missing' }),
  ], [{ id: 'g', seller: '합성업체', displayedFee: 3000, confirmedFee: null, budgetId: null }]);
  assert.equal(result.message.totals.shippingUnconfirmedGroups, 1);
  assert.equal(result.message.totals.shippingUnconfirmedItems, 4);
  assert.equal(result.message.totals.shippingConfirmed, 0);
  assert.equal(buildItemTables(result.message)[0].unconfirmedShippingCount, 5);
});

test('확인된 개별 무료배송은 추가 확인 문구 없이 기존 V1로 왕복한다', () => {
  const result = build([row('free', { shippingType: 'free', shippingFeeConfirmed: true })]);
  assert.equal(result.message.totals.shippingUnconfirmedItems, undefined);
  assert.doesNotMatch(result.text, /배송비 묶음 미확인:/);
  assert.equal(parsePurchaseMessage(result.text).status, 'parsed');
});

test('추가 집계 줄이 없는 기존 V1도 읽고 누락된 배송 확인 대상은 재계산한다', () => {
  const result = build([row('legacy')]);
  const lines = result.text.split('\n').slice(0, -1).filter(line => !line.startsWith('배송비 묶음 미확인:'));
  const parsed = parsePurchaseMessage(reseal(lines));
  assert.equal(parsed.status, 'parsed');
  assert.equal(parsed.message.totals.shippingUnconfirmedItems, 1);
});

test('추가 집계가 본문과 다르면 확인값이 맞아도 합계 오류로 검토한다', () => {
  const result = build([row('tampered')]);
  const lines = result.text.split('\n').slice(0, -1).map(line => line.startsWith('배송비 묶음 미확인:') ? '배송비 묶음 미확인: 9개 품목' : line);
  const parsed = parsePurchaseMessage(reseal(lines));
  assert.equal(parsed.status, 'review');
  assert.ok(parsed.reasons.some(reason => reason.code === 'total-mismatch'));
});
