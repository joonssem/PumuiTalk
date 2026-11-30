// 저장해 둔 합성 초안으로 구매 화면을 그려 항목 사이의 연결을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createPurchaseDraftStore, PURCHASE_DRAFT_KEY } from '../../storage/purchase-draft.ts';
import { createManualItem } from './model.ts';

const priced = (id, over = {}) => ({ ...createManualItem('gmarket', `합성 ${id}`), id, quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, userVerified: true, budgetId: 'b', budgetName: '합성 예산', shippingFeeConfirmed: true, ...over });

test('구매 화면은 쇼핑몰 바로가기와 빼 둔 상품·빈 구매 목적 안내를 제공한다', async () => {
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
    assert.doesNotMatch(html, /품목 직접 등록|직접 추가|장바구니에 없는 물품|직접 입력해/);
    assert.match(html, /쇼핑몰 장바구니에 상품을 담은 뒤 복사해 붙여넣으세요/);
    assert.match(html, /aria-label="합성 담은 삭제"/);
    const shortcuts = html.match(/<nav[^>]*aria-label="쇼핑몰 바로가기"[\s\S]*?<\/nav>/)?.[0];
    assert.ok(shortcuts, '구매 요청에서 쇼핑몰을 바로 열 수 있어야 한다');
    for (const [name, url] of [
      ['G마켓', 'https://www.gmarket.co.kr/'], ['아이스크림몰', 'https://www.i-screammall.co.kr/'],
      ['11번가', 'https://www.11st.co.kr/'], ['YES24', 'https://www.yes24.com/'],
      ['이마트몰', 'https://emart.ssg.com/'], ['교보문고', 'https://www.kyobobook.co.kr/'],
    ]) {
      assert.ok(shortcuts.includes(`href="${url}"`));
      assert.ok(shortcuts.includes(name));
    }
    assert.equal([...shortcuts.matchAll(/target="_blank" rel="noopener noreferrer"/g)].length, 6);
    assert.doesNotMatch(shortcuts, /위메프|옥션|wemakeprice|auction\.co\.kr/);
    assert.doesNotMatch(shortcuts, /href="https:\/\/www\.coupang\.com/);
    assert.match(shortcuts, /쿠팡/);
    assert.match(shortcuts, /사용 재개 확인 전/);
    assert.match(shortcuts, /분석 준비 중/);
    assert.match(html, /<option value="coupang" disabled="">쿠팡 \(분석 준비 중\)<\/option>/);
    assert.doesNotMatch(shortcuts, /분석 미지원/);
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
