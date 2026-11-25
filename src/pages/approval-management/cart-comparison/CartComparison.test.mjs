import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { compareCart, EMPTY_LINK_STATE, linkCartItem, unlinkCartItem } from '../../../domain/approval/cart-comparison.ts';
import { analyzeComparisonInput } from './cart-input.ts';

const money = value => ({ value, status: 'confirmed' });
const item = { number: 1, shop: 'yes24', productName: '합성 도서', seller: null, option: null,
  productUrl: 'https://www.yes24.com/Product/Goods/123', quantity: 2, unit: '개',
  unitPrice: money(4000), amount: money(8000), shipping: { kind: 'item', fee: money(0) } };

test('대조 UI의 합성 초기 화면은 닫혀 있고 붙여넣기와 수동 판별을 제공한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { CartComparison } = await server.ssrLoadModule('/src/pages/approval-management/cart-comparison/CartComparison.tsx');
    const html = renderToStaticMarkup(React.createElement(CartComparison, { versionId: 'synthetic', messageItems: [item] }));
    assert.match(html, /<details class="am-match"><summary>현재 장바구니와 대조/);
    assert.match(html, /아직 대조하지 않음/);
    assert.match(html, /현재 장바구니 내용.*<textarea/);
    assert.match(html, /자동 판별.*YES24.*장바구니 분석/);
  } finally {
    await server.close();
  }
});

test('합성 분석 결과의 수량 차이, 해제 후 직접 재연결 및 요청 불변을 확인한다', () => {
  const raw = '[합성 도서](https://www.yes24.com/Product/Goods/123)\n수량감소수량증가 1\n변경 4,000원';
  const analysis = analyzeComparisonInput(raw, undefined, { importBatchId: 'synthetic', importedAt: '2026-01-01T00:00:00Z' });
  assert.equal(analysis.status, 'ready');
  const expected = structuredClone(item);
  const messageItems = Object.freeze([Object.freeze(structuredClone(item))]);
  const inspect = linkState => compareCart({ shop: analysis.shop, cart: analysis.cart, messageItems, linkState }).items[0];
  const first = inspect(EMPTY_LINK_STATE);
  assert.equal(first.status, 'different');
  assert.deepEqual(first.quantity, { original: 2, current: 1, status: 'changed' });
  const detached = unlinkCartItem(EMPTY_LINK_STATE, 1);
  assert.equal(inspect(detached).status, 'needs-link');
  const linked = inspect(linkCartItem(detached, 1, first.cartItemId));
  assert.equal(linked.linkedBy, 'manual');
  assert.equal(linked.status, 'different');
  assert.deepEqual(messageItems[0], expected);
});
