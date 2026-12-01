// 분석 결과의 한 줄 선택 목록을 확인한다. 품목·업체·옵션·금액은 모두 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';
import { emptyDraftView, filterDraftView, keepDraft, revealDraft, selectionSummary, toggleDraft, visibleDrafts } from './draft-list-state.ts';

const item = (id, over = {}) => ({
  ...createManualItem('gmarket', `합성 ${id}`), id, seller: '합성상사', quantity: 2, discountedUnitPrice: 500, calculatedAmount: 1000, ...over,
});
const drafts = [
  item('연필'), item('지우개', { seller: '합성문구', selected: false }), item('자', { option: '투명 30cm' }),
  item('', { productName: '', selected: true }),
];
const ids = view => visibleDrafts(drafts, view).map(entry => entry.id);

test('상품명·옵션·판매업체로 찾고 선택한 것만 볼 수 있으며 선택은 바꾸지 않는다', () => {
  assert.deepEqual(ids(emptyDraftView), ['연필', '지우개', '자', '']);
  assert.deepEqual(ids(filterDraftView(emptyDraftView, { query: '연필' })), ['연필']);
  assert.deepEqual(ids(filterDraftView(emptyDraftView, { query: ' 30CM ' })), ['자']);
  assert.deepEqual(ids(filterDraftView(emptyDraftView, { query: '문구' })), ['지우개']);
  assert.deepEqual(ids(filterDraftView(emptyDraftView, { onlySelected: true })), ['연필', '자', '']);
  assert.deepEqual(ids(filterDraftView(emptyDraftView, { query: '문구', onlySelected: true })), []);
  assert.deepEqual(drafts.map(entry => entry.selected), [true, false, true, true]);
});

test('고친 줄은 조건에서 벗어나도 검색이나 필터를 바꾸기 전까지 남긴다', () => {
  const only = filterDraftView(emptyDraftView, { onlySelected: true });
  const kept = keepDraft(only, '지우개');
  assert.deepEqual(ids(kept), ['연필', '지우개', '자', '']);
  // 검색을 바꾸면 남겨 둔 줄이 빠진다. 이름 없는 품목은 판매업체 이름으로 걸린다.
  assert.deepEqual(ids(filterDraftView(kept, { query: '상사' })), ['연필', '자', '']);
});

test('줄을 펼치고 접으며, 확인 목록에서 고르면 필터에 가린 줄도 보이고 펼친다', () => {
  const opened = toggleDraft(emptyDraftView, '자');
  assert.deepEqual([...opened.open], ['자']);
  assert.deepEqual([...toggleDraft(opened, '자').open], []);
  const hidden = filterDraftView(emptyDraftView, { query: '연필' });
  const revealed = revealDraft(hidden, drafts, '지우개');
  assert.deepEqual([revealed.query, revealed.onlySelected, [...revealed.open]], ['', false, ['지우개']]);
  // 이미 보이는 줄이면 검색은 유지한다.
  assert.equal(revealDraft(hidden, drafts, '연필').query, '연필');
});

test('전체 개수와 선택 개수를 알리고 이름 없는 선택은 따로 알린다', () => {
  assert.equal(selectionSummary(drafts), '4개 중 3개 선택 (상품명이 없는 1개는 담기지 않아요)');
  assert.equal(selectionSummary(drafts.slice(0, 2)), '2개 중 1개 선택');
});

async function withServer(run) {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try { await run(path => server.ssrLoadModule(path)); } finally { await server.close(); }
}
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

test('한 상품 한 줄로 보이고 펼친 줄에서만 기존 입력을 쓴다', async () => {
  await withServer(async load => {
    const { DraftList } = await load('/src/pages/purchase-request/draft-list/DraftList.tsx');
    const { ItemCard } = await load('/src/pages/purchase-request/PurchaseRequest.tsx');
    const list = [
      item('연필', { warnings: [{ code: 'selection', message: '합성 선택 해제 이유' }], selected: false, budgetName: '합성 예산' }),
      item('자', { option: '투명 30cm', calculatedAmount: null }),
    ];
    const props = {
      drafts: list, duplicates: new Set(['자']), onView() {}, onChange() {},
      renderDetail: (entry, onChange) => React.createElement(ItemCard, { item: entry, review: true, embedded: true, onChange, onRemove() {} }),
    };
    const closed = render(DraftList, { ...props, view: emptyDraftView });
    assert.equal((closed.match(/<li /g) ?? []).length, 2);
    assert.doesNotMatch(closed, /class="fields"|합성 선택 해제 이유|모두 확인/);
    assert.match(closed, /2개 중 1개 선택/);
    assert.match(closed, /<input[^>]*aria-label="분석 결과 검색"/);
    assert.match(closed, /선택한 것만 보기/);
    for (const text of ['합성상사', '합성 자', '옵션 투명 30cm', '수량 2개', '1,000원', '금액 미확인', '예산 합성 예산']) assert.ok(closed.includes(text), text);
    assert.match(closed, /▲ 선택 확인/);
    assert.match(closed, /▲ 중복 후보/);
    // 확인 목록의 이동 대상은 접힌 줄에도 있다.
    assert.match(closed, /<li id="review-연필" tabindex="-1"[^>]*data-state="review"/);
    assert.match(closed, /<input type="checkbox" aria-label="합성 자 옵션 투명 30cm 선택" checked=""/);
    assert.match(closed, /<button[^>]*aria-expanded="false"[^>]*aria-label="합성 연필 펼치기"/);

    const open = render(DraftList, { ...props, view: toggleDraft(emptyDraftView, '연필') });
    assert.equal((open.match(/class="fields"/g) ?? []).length, 1);
    assert.match(open, /aria-expanded="true"[^>]*aria-label="합성 연필 접기"/);
    assert.match(open, /합성 선택 해제 이유/);
    assert.match(open, /<button[^>]*aria-label="합성 연필 삭제"[^>]*>삭제<\/button>/);
    // 펼친 칸은 선택 상자를 하나 더 만들지 않는다.
    assert.equal((open.match(/aria-label="합성 연필 선택"|합성 연필 선택<\/span>/g) ?? []).length, 1);
    assert.equal((open.match(/id="review-연필"/g) ?? []).length, 1);

    const none = render(DraftList, { ...props, view: filterDraftView(emptyDraftView, { query: '없는말' }) });
    assert.match(none, /조건에 맞는 상품이 없어요/);
    assert.match(none, /2개 중 1개 선택/);
  });
});

test('선택된 금액 확인 전 품목에는 확인 전 상태를 표시하고 확인된 품목·선택 해제 품목과 구분한다', async () => {
  await withServer(async load => {
    const { DraftList } = await load('/src/pages/purchase-request/draft-list/DraftList.tsx');
    const partialList = [
      item('추정선택', { selected: true, calculatedAmount: 12000, priceVerified: false, userVerified: false, warnings: [] }),
      item('대조완료', { selected: true, calculatedAmount: 5000, priceVerified: true, warnings: [] }),
      item('제외품목', { selected: false, calculatedAmount: 13000, priceVerified: false, warnings: [{ code: 'selection', message: '합성 제외' }] }),
    ];
    const html = render(DraftList, {
      drafts: partialList, view: emptyDraftView, duplicates: new Set(), onView() {}, onChange() {}, renderDetail: () => null,
    });
    const rows = html.match(/<li[\s\S]*?<\/li>/g) ?? [];
    assert.equal(rows.length, 3);
    assert.match(rows[0], /합성 추정선택/);
    assert.match(rows[0], /▲ 금액 확인 전/);
    assert.match(rows[0], /data-state="review"/);
    assert.match(rows[1], /합성 대조완료/);
    assert.doesNotMatch(rows[1], /▲ 금액 확인 전/);
    assert.match(rows[2], /합성 제외품목/);
    assert.match(rows[2], /▲ 선택 확인/);
    assert.doesNotMatch(rows[2], /▲ 금액 확인 전/);
  });
});
