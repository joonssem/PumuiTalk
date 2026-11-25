import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';

test('전달된 행을 그대로 집계하고 미확인 금액과 미지정 예산을 텍스트로 구분한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { PurchaseStatusSummary, PurchaseItemStatus } = await server.ssrLoadModule('/src/pages/purchase-request/status/PurchaseStatusSummary.tsx');
    const base = createManualItem('yes24', '합성 도서');
    const items = [
      { ...base, calculatedAmount: null, priceVerified: true },
      { ...base, calculatedAmount: 1200, selected: false },
      { ...base, calculatedAmount: 0, userVerified: true, budgetId: 'a' },
      { ...base, calculatedAmount: 600, priceVerified: true, budgetId: 'b', parentItemId: base.id },
    ];
    const html = renderToStaticMarkup(React.createElement(PurchaseStatusSummary, { items }));
    assert.match(html, /품목 수<\/dt><dd>4개/);
    assert.match(html, /금액 확인 필요<\/dt><dd>2개/);
    assert.match(html, /예산 미지정<\/dt><dd>2개/);
    for (const item of items.slice(0, 2)) {
      assert.match(renderToStaticMarkup(React.createElement(PurchaseItemStatus, { item })), /금액 확인 필요.*예산 미지정/);
    }
    for (const item of items.slice(2)) {
      assert.match(renderToStaticMarkup(React.createElement(PurchaseItemStatus, { item })), /금액 확인됨.*예산 지정됨/);
    }
    assert.equal((renderToStaticMarkup(React.createElement(PurchaseStatusSummary, { items: [] })).match(/0개/g) ?? []).length, 3);
  } finally {
    await server.close();
  }
});
