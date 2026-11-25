// 서버 렌더링에 사용하는 자료는 모두 합성 자료다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('품목별 접근 이름을 구분하고 분할을 처음 열 때 오류를 표시하지 않는다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { BudgetControls, SplitEditor } = await server.ssrLoadModule('/src/pages/purchase-request/budget/BudgetControls.tsx');
    const item = { id: 'synthetic', productName: '합성 도서', quantity: 3, calculatedAmount: 3000, selected: true, budgetName: null };
    const html = renderToStaticMarkup(React.createElement(BudgetControls, { items: [item], recentBudgets: [{ id: null, name: '합성 최근' }], favoriteBudgets: [{ id: 'f', name: '합성 즐겨찾기' }], onAssignBudget() { return { ok: true }; }, onSplitItem() { return { ok: true }; } }));
    assert.match(html, /합성 도서/); assert.match(html, /합성 최근/); assert.match(html, /합성 즐겨찾기/);
    assert.match(html, /aria-label="합성 도서 수량 분할"/);
    const initial = renderToStaticMarkup(React.createElement(SplitEditor, { item, onSplitItem() { return { ok: true }; } }));
    assert.match(initial, /aria-label="합성 도서 분할 1 수량"/);
    assert.match(initial, /aria-label="합성 도서 분할 2 수량"/);
    assert.doesNotMatch(initial, /budget-errors|disabled|확인한 상품금액/);
    const unchecked = renderToStaticMarkup(React.createElement(SplitEditor, { item: { ...item, calculatedAmount: null }, onSplitItem() { throw new Error('원본 금액 없이 분할'); } }));
    assert.match(unchecked, /href="#purchase-items"/);
    assert.doesNotMatch(unchecked, /수량 분할 적용/);
  } finally { await server.close(); }
});

test('일괄 바는 선택 품목이 있을 때만 그리고 hideBulk로 숨길 수 있다 (합성 자료)', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { BudgetBulkBar, BudgetControls, SplitEditor } = await server.ssrLoadModule('/src/pages/purchase-request/budget/BudgetControls.tsx');
    const picked = { id: 'a', productName: '합성 A', quantity: 2, calculatedAmount: 2000, selected: true, budgetName: '합성 기존', budgetId: null };
    const other = { id: 'b', productName: '합성 B', quantity: 1, selected: false, budgetName: null, budgetId: null };
    const props = { recentBudgets: [{ id: null, name: '합성 최근' }], favoriteBudgets: [{ id: 'f', name: '합성 즐겨찾기' }], onAssignBudget() { return { ok: true }; } };
    const bar = renderToStaticMarkup(React.createElement(BudgetBulkBar, { items: [picked, other], ...props }));
    assert.match(bar, /선택 1개/); assert.match(bar, /합성 즐겨찾기/); assert.match(bar, /합성 최근/);
    assert.match(bar, /이미 예산이 지정된 1개도 바뀝니다/); assert.match(bar, /disabled/);
    assert.equal(renderToStaticMarkup(React.createElement(BudgetBulkBar, { items: [other], ...props })), '');
    const controls = (hideBulk) => renderToStaticMarkup(React.createElement(BudgetControls, { items: [picked], ...props, hideBulk, onSplitItem() { return { ok: true }; }, onClearSplit() {} }));
    assert.match(controls(false), /budget-bulk-bar/); assert.doesNotMatch(controls(true), /budget-bulk-bar/);
    const split = renderToStaticMarkup(React.createElement(SplitEditor, { item: picked, onSplitItem() { return { ok: true }; } }));
    assert.match(split, /<table class="budget-split-table"/); assert.match(split, /data-label="수량"/); assert.match(split, /남은 수량/);
  } finally { await server.close(); }
});

test('단가를 고친 품목의 분할은 고친 계산 금액을 원본으로 보고 옛 표시 금액을 쓰지 않는다 (합성 자료)', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { SplitEditor } = await server.ssrLoadModule('/src/pages/purchase-request/budget/BudgetControls.tsx');
    // 수량을 고쳐 단가를 알 수 없게 된 품목: 장바구니의 옛 표시 금액으로 나누지 않고 입력을 요청한다.
    const edited = { id: 'e', productName: '합성 수정', quantity: 4, discountedUnitPrice: null, calculatedAmount: null,
      displayedPayableAmount: 10000, priceSource: 'user', selected: true, budgetName: null };
    const html = renderToStaticMarkup(React.createElement(SplitEditor, { item: edited, onSplitItem() { throw new Error('옛 금액으로 분할'); } }));
    assert.match(html, /원본 상품금액이 미확인/);
    assert.doesNotMatch(html, /수량 분할 적용/);
  } finally { await server.close(); }
});
