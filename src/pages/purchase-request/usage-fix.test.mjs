// 2-1 점검에서 고른 화면 수정의 정적 렌더를 확인한다. 품목·업체·예산은 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from './model.ts';
import { itemTodo } from './status/item-todo.ts';
import { buildSteps } from './inline/inline-state.ts';

const item = (over = {}) => ({ ...createManualItem('elevenst', '합성 필기구'), id: 'p', seller: '합성업체', option: '합성 파랑', quantity: 2, discountedUnitPrice: 1500, calculatedAmount: 3000, ...over });
const counts = (over = {}) => ({ itemCount: 1, budgetItemIds: [], amountItemIds: [], shippingKeys: [], deferredKeys: [], input: 0, unchecked: 0, deferred: 0, ...over });

test('진행 단계의 복사 설명은 비어 있는 구매 목적을 알린다', () => {
  const input = { hasAnalysis: false, draftCount: 0, itemCount: 1, selectedCount: 1, budgetPending: 0, amountPending: 0, shippingPending: 0, shippingDeferred: 0, canCopy: true };
  assert.match(buildSteps({ ...input, purposeMissing: true }).at(-1).detail, /구매 목적 비어 있음/);
  assert.doesNotMatch(buildSteps(input).at(-1).detail, /구매 목적/);
});

test('2-1 수정 화면', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const load = path => server.ssrLoadModule(`/src/pages/purchase-request/${path}`);
    const { SendCheck, InputProgress, NextCheckBar } = await load('inline/InlineSetup.tsx');
    const { ItemCard } = await load('PurchaseRequest.tsx');
    const { SetAsideList } = await load('list/SetAsideList.tsx');
    const { ImportNotes } = await load('list/ImportNotes.tsx');
    const { AnalysisReview } = await load('review/AnalysisReview.tsx');
    const html = (component, props) => renderToStaticMarkup(React.createElement(component, props));

    // 3. 구매 목적
    const send = html(SendCheck, { counts: counts(), purposeMissing: true });
    assert.match(send, /<a [^>]*href="#request-info"[^>]*>‘어디에 쓰나요[?]’ 비어 있음<\/a>/);
    assert.match(send, /data-state="todo"/);
    assert.match(send, /▲ 보내기 전 확인/);
    assert.doesNotMatch(send, /모두 끝났/);
    assert.match(send, /물품 구입/);
    assert.match(html(SendCheck, { counts: counts() }), /모두 끝났어요/);
    const progress = html(InputProgress, { counts: counts(), purposeMissing: true });
    assert.match(progress, /‘어디에 쓰나요[?]’ 비어 있음/);
    assert.doesNotMatch(progress, /모두 끝났/);

    // 7. 다음 확인할 곳
    const bar = html(NextCheckBar, { counts: counts({ amountItemIds: ['p'], unchecked: 1, budgetItemIds: ['p'], input: 1 }) });
    assert.match(bar, /남은 입력·확인 2건/);
    assert.match(bar, /<button[^>]*>다음 확인할 곳<\/button>/);
    assert.doesNotMatch(bar, /모두 확인/);
    assert.equal(html(NextCheckBar, { counts: counts() }), '');

    // 8. 요약 카드
    const card = over => { const row = item(over); return html(ItemCard, { item: row, todo: itemTodo(row), onChange() {}, onRemove() {} }); };
    const compact = card();
    for (const text of ['합성 필기구', '합성 파랑', '수량 2개', '단가 1,500원', '3,000원', '금액 확인']) assert.ok(compact.includes(text), text);
    assert.doesNotMatch(compact, /class="fields"/);
    assert.match(compact, /<button[^>]*aria-expanded="false"[^>]*>상품 수정<\/button>/);
    for (const needs of [{ calculatedAmount: null, discountedUnitPrice: null }, { productName: '' }]) {
      const open = card(needs);
      assert.match(open, /class="fields"/);
      assert.match(open, /입력이 필요해 수정 칸을 펼쳤어요/);
    }
    assert.match(card({ calculatedAmount: null, discountedUnitPrice: null }), /data-need-focus="amount"/);
    assert.doesNotMatch(card({ selected: false, calculatedAmount: null }), /class="fields"/);
    // 담기 전 카드는 그대로 펼친다.
    assert.match(html(ItemCard, { item: item(), review: true, onChange() {}, onRemove() {} }), /class="fields"/);

    // 4. 빼 둔 상품과 가져올 때 알림
    const aside = html(SetAsideList, { items: [item({ selected: false, warnings: [{ code: 'selection', message: '합성 해제 이유' }] })], onRestore() {} });
    assert.match(aside, /<details(?![^>]* open)/);
    assert.match(aside, /빼 둔 상품 1개/);
    for (const text of ['합성 필기구', '합성 파랑', '3,000원', '합성 해제 이유']) assert.ok(aside.includes(text), text);
    assert.match(aside, /<button[^>]*aria-label="합성 필기구 합성 파랑 다시 담기"[^>]*>다시 담기<\/button>/);
    assert.equal(html(SetAsideList, { items: [], onRestore() {} }), '');
    const notes = html(ImportNotes, { notes: [{ key: 'one', shop: 'yes24', warnings: [{ code: 'boundary', message: '합성 제외한 행' }] }] });
    assert.match(notes, /가져올 때 알림 1건/);
    assert.match(notes, /빠진 상품 확인/);
    assert.match(notes, /합성 제외한 행/);
    assert.match(notes, /YES24/);
    assert.equal(html(ImportNotes, { notes: [] }), '');
    const review = html(AnalysisReview, { drafts: [item({ warnings: [{ code: 'selection', message: '합성' }] })], warnings: [] });
    assert.match(review, /옵션 합성 파랑/);
  } finally { await server.close(); }
});
