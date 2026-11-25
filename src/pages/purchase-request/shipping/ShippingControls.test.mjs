import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';
import { budgetCandidates, validateConfirmation } from './shipping-validation.ts';

const group = { id: 'ship', shop: 'yes24', seller: '합성 판매처', itemIds: ['parent'], displayedFee: 3000,
  expectedFee: null, confirmedFee: null, confirmedAt: null, freeShippingThreshold: null, budgetId: null };
const parent = { ...createManualItem('yes24', '합성 도서'), id: 'parent', budgetId: 'old', shippingGroupId: 'ship' };
const items = [parent,
  { ...parent, id: 'a', parentItemId: parent.id, budgetId: 'a', budgetName: '합성 예산 A' },
  { ...parent, id: 'b', parentItemId: parent.id, budgetId: 'b', budgetName: '합성 예산 B' },
];

test('분할 원본을 제외하고 여러 예산 중 하나를 명시적으로 선택해야 유료 배송비를 확정할 수 있다', () => {
  const candidates = budgetCandidates(group, items);
  assert.deepEqual(candidates.map(budget => budget.id), ['a', 'b']);
  assert.equal(validateConfirmation('3000', '', candidates).ok, false);
  assert.equal(validateConfirmation('3000', 'old', candidates).ok, false);
  assert.deepEqual(validateConfirmation('3000', 'a', candidates), { ok: true, fee: 3000, budgetId: 'a' });
  assert.deepEqual(validateConfirmation('0', '', candidates), { ok: true, fee: 0, budgetId: null });
  assert.equal(validateConfirmation('3000', '', candidates.slice(0, 1), true).ok, false);
  for (const invalid of ['', '-1', '1.5', '9007199254740992']) {
    assert.equal(validateConfirmation(invalid, 'a', candidates).ok, false);
  }
});

test('참고 금액, 미확인 상태와 확정 0원을 구별해서 표시한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { ShippingControls } = await server.ssrLoadModule('/src/pages/purchase-request/shipping/ShippingControls.tsx');
    const props = { items, onConfirm() { throw new Error('사용자 입력 없이 확정함'); }, onClear() {} };
    const pending = renderToStaticMarkup(React.createElement(ShippingControls, { ...props, groups: [group] }));
    assert.match(pending, /참고 표시값.*3,000원/);
    assert.match(pending, /미확인/);
    assert.match(pending, /부담 예산 선택/);
    assert.match(pending, /합성 예산 A/);
    const confirmed = renderToStaticMarkup(React.createElement(ShippingControls, {
      ...props, groups: [{ ...group, confirmedFee: 0, budgetId: 'a' }],
    }));
    assert.match(confirmed, /확정 배송비.*0원/);
    assert.match(confirmed, /확정 해제/);
  } finally {
    await server.close();
  }
});
