// 품목내역 표 미리보기와 표 복사 상태를 확인한다. 품목·업체·예산·금액은 모두 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { buildPurchaseMessage } from '../../../messenger/index.ts';
import { createPurchaseDraftStore } from '../../../storage/purchase-draft.ts';
import { createManualItem } from '../model.ts';
import { remainingNotes, shownTableCopy } from './item-table-state.ts';

const item = (id, over = {}) => ({
  ...createManualItem('gmarket', `합성 ${id}`), id, quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000,
  userVerified: true, budgetId: 'a', budgetName: '합성 예산', shippingType: 'free', shippingFeeConfirmed: true, ...over,
});
const build = (items) => buildPurchaseMessage({ purpose: '합성 목적', requestId: 'PT-synthetic', items, shippingGroups: [] });

test('남은 항목은 있는 것만 적고, 모두 확인했으면 비운다', () => {
  assert.deepEqual(remainingNotes({ rows: [], unconfirmedCount: 0, unknownCount: 0, unconfirmedShippingCount: 0 }), []);
  assert.deepEqual(remainingNotes({
    rows: [{ issues: ['unit-price-unknown'] }, { issues: ['quantity-unknown'] }], unconfirmedCount: 2, unknownCount: 1, unconfirmedShippingCount: 3,
  }), ['금액 확인 전 2개', '금액 미확인 1개', '단가 미확인 1개', '수량 미확인 1개', '배송비 확인 전 3건']);
});

test('메시지나 표 내용이 바뀌면 이전 표 복사 표시를 보이지 않는다', () => {
  const copy = { key: 0, ok: true, text: '표', message: '메시지' };
  assert.equal(shownTableCopy(copy, 0, '표', '메시지'), copy);
  assert.equal(shownTableCopy(copy, 1, '표', '메시지'), null);
  assert.equal(shownTableCopy(copy, 0, '다른 표', '메시지'), null);
  assert.equal(shownTableCopy(copy, 0, '표', '다른 메시지'), null);
  assert.equal(shownTableCopy(null, 0, '표', '메시지'), null);
});

async function withServer(run) {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try { await run(path => server.ssrLoadModule(path)); } finally { await server.close(); }
}
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

test('예산마다 7개 칸의 표와 합계, 남은 항목을 보이고 복사는 막지 않는다', async () => {
  await withServer(async load => {
    const { ItemTablePreview } = await load('/src/pages/purchase-request/item-table/ItemTablePreview.tsx');
    const result = build([
      item('확인'),
      item('확인전', { userVerified: false, shippingFeeConfirmed: false, shippingType: 'unknown' }),
      item('없음', { budgetId: 'b', budgetName: '다른 예산', quantity: null, discountedUnitPrice: null, calculatedAmount: null }),
    ]);
    const html = render(ItemTablePreview, { message: result.message, messageText: result.text, onEditItem() {}, onShipping() {} });
    assert.equal((html.match(/<table/g) ?? []).length, 2);
    const headers = [...html.match(/<thead>[\s\S]*?<\/thead>/)[0].matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(match => match[1]);
    assert.deepEqual(headers, ['순번', '내용', '규격', '수량', '단위', '예상단가', '예상금액']);
    assert.match(html, /합성 예산/);
    assert.match(html, /다른 예산/);
    assert.match(html, /합계 <strong>2,000원<\/strong>/);
    assert.match(html, /합계 <strong>0원<\/strong>/);
    // 확인 전·미확인은 글자와 기호로 함께 보인다.
    assert.match(html, /▲ 금액 확인 전/);
    assert.match(html, /▲ 금액 미확인/);
    assert.match(html, /▲ 수량 미확인/);
    assert.match(html, /<td[^>]*data-attention="true"[^>]*>▲ 1,000<\/td>/);
    assert.match(html, /<td[^>]*data-attention="true"[^>]*>▲ 미확인<\/td>/);
    assert.match(html, /확인하지 않은 배송비 1건은 합계에서 뺐어요/);
    assert.match(html, /<button[^>]*>배송비 확인하러 가기<\/button>/);
    assert.match(html, /남은 항목: 금액 확인 전 1개 · 배송비 확인 전 1건/);
    assert.match(html, /<button[^>]*aria-label="합성 예산 표 복사"[^>]*>표 복사<\/button>/);
    assert.doesNotMatch(html, /disabled/);
    assert.match(html, /<button[^>]*aria-label="1-1 합성 확인 고치기"[^>]*>고치기<\/button>/);
    // 좁은 화면에서는 표 안에서 가로로 움직이며 키보드로도 닿는다.
    assert.match(html, /role="region"[^>]*aria-label="합성 예산 품목내역 표"[^>]*tabindex="0"/);
    assert.match(html, /<input type="checkbox"[^>]*checked=""[^>]*\/>제목 줄도 복사/);
  });
});

test('모두 확인한 표는 완료를 알리고 배송비 행은 배송비 확인으로 보낸다', async () => {
  await withServer(async load => {
    const { ItemTablePreview } = await load('/src/pages/purchase-request/item-table/ItemTablePreview.tsx');
    const result = buildPurchaseMessage({
      purpose: '', requestId: 'PT-synthetic', items: [item('a', { shippingGroupId: 'g', shippingType: 'paid', budgetId: null, budgetName: null })],
      shippingGroups: [{ id: 'g', shop: 'gmarket', seller: '합성상사', itemIds: ['a'], displayedFee: 3000, expectedFee: null, freeShippingThreshold: null, confirmedFee: 3000, confirmedAt: '2026-01-01T00:00:00Z', budgetId: null }],
    });
    const html = render(ItemTablePreview, { message: result.message, messageText: result.text, onEditItem() {}, onShipping() {} });
    assert.match(html, /예산 미지정/);
    assert.match(html, /합계 <strong>4,000원<\/strong>/);
    assert.match(html, /✓ 모든 행의 금액과 배송비를 확인했어요/);
    assert.doesNotMatch(html, /남은 항목|합계에서 뺐어요|▲/);
    assert.match(html, /<button[^>]*aria-label="1-2 배송비 보기"[^>]*>배송비 보기<\/button>/);
  });
});

test('클립보드에 복사하지 못하면 직접 복사할 표 글을 보인다', async () => {
  await withServer(async load => {
    const { TableCopyResult } = await load('/src/pages/purchase-request/item-table/ItemTablePreview.tsx');
    const failed = render(TableCopyResult, { copy: { key: 0, ok: false, text: '1-1\t합성', message: 'm' }, name: '합성 예산' });
    assert.match(failed, /복사하지 못했어요/);
    assert.match(failed, /<textarea[^>]*readOnly=""[^>]*aria-label="합성 예산 표 직접 복사"[^>]*>1-1\t합성<\/textarea>/i);
    assert.match(render(TableCopyResult, { copy: { key: 0, ok: true, text: '글', message: 'm' }, name: '합성 예산' }), /✓ 표를 복사했어요/);
    assert.doesNotMatch(render(TableCopyResult, { copy: null, name: '합성 예산' }), /복사했어요|textarea/);
  });
});

test('구매 화면은 담은 품목이 있을 때 완성된 메시지 뒤에 표를 보인다', async () => {
  const draft = (items) => ({ items, purpose: '', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-synthetic' });
  for (const [items, expected] of [[[item('a')], true], [[], false]]) {
    const values = new Map();
    const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    assert.equal(createPurchaseDraftStore(storage).save(draft(items)).status, 'saved');
    await withServer(async load => {
      globalThis.window = { localStorage: storage };
      try {
        const { PurchaseRequest } = await load('/src/pages/purchase-request/PurchaseRequest.tsx');
        const html = render(PurchaseRequest, {});
        assert.equal(html.includes('id="item-table"'), expected);
        assert.equal(html.includes('href="#item-table"'), expected);
        if (expected) {
          assert.ok(html.indexOf('id="final-message"') < html.indexOf('id="item-table"'));
          assert.match(html, /id="item-card-a"/);
        }
      } finally { delete globalThis.window; }
    });
  }
});
