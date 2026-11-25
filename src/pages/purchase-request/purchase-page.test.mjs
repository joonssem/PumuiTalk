// 저장해 둔 합성 초안으로 구매 화면을 그려 항목 사이의 연결을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createPurchaseDraftStore, PURCHASE_DRAFT_KEY } from '../../storage/purchase-draft.ts';
import { createManualItem } from './model.ts';

const priced = (id, over = {}) => ({ ...createManualItem('gmarket', `합성 ${id}`), id, quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, userVerified: true, budgetId: 'b', budgetName: '합성 예산', shippingFeeConfirmed: true, ...over });

test('빼 둔 상품은 목록 수에서 빠지고 빈 구매 목적은 보내기 전 확인에 보인다', async () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(createPurchaseDraftStore(storage).save({
    items: [priced('담은'), priced('뺀', { selected: false })], purpose: '', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-synthetic',
  }).status, 'saved');
  assert.ok(values.has(PURCHASE_DRAFT_KEY));
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  globalThis.window = { localStorage: storage };
  try {
    const { PurchaseRequest } = await server.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx');
    const html = renderToStaticMarkup(React.createElement(PurchaseRequest));
    const send = html.match(/<section class="send-check"[\s\S]*?<\/section>/)[0];
    assert.match(send, /구매 목적 비어 있음/);
    assert.doesNotMatch(send, /모두 끝났/);
    assert.match(html, /<span class="title-count">1<\/span>/);
    assert.match(html, /빼 둔 상품 1개/);
    assert.match(html, /<span>담긴 품목<\/span><strong>1개<\/strong>/);
    assert.match(html, /배송비 제외 · 상품금액 확인 완료/);
    assert.match(html, /id="purpose-input"/);
    // 빼 둔 상품은 메시지에 담기지 않는다.
    assert.doesNotMatch(html.match(/<textarea id="message-text"[^>]*>[\s\S]*?<\/textarea>/)[0], /합성 뺀/);
  } finally {
    delete globalThis.window;
    await server.close();
  }
});
