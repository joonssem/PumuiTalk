// 저장해 둔 합성 초안으로 구매 화면을 그려 항목 사이의 연결을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createPurchaseDraftStore, PURCHASE_DRAFT_KEY } from '../../storage/purchase-draft.ts';
import { analyzeCart } from '../../parsers/index.ts';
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
    assert.match(html, /살 것만 체크/);
    assert.match(html, /어디부터 어디까지 복사할지 고르지 않아도 돼요/);
    // 저장한 품목이 있으면 담기 화면에 묶음 요약과 다음 버튼이 있고, 보내기 화면은 숨겨 둔다.
    assert.match(html, /다른 쇼핑몰 더 담기/);
    assert.match(html, /다 담았어요 →/);
    assert.match(html, /<div class="stage" hidden=""><section class="panel final-message"/);
    assert.match(html, /<details class="panel advanced-setup stage-advanced"><summary>자세히/);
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
    assert.match(send, /‘어디에 쓰나요[?]’ 비어 있음/);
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

test('ItemCard는 상품명 없는 품목의 선택 이름과 수량/단가 누락 초점 대상을 정확히 연결한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ItemCard, EmptyDraftsNotice } = await server.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx');
    const missingQty = { ...createManualItem('gmarket', ''), id: 'q1', quantity: null, discountedUnitPrice: 1000, calculatedAmount: null };
    const qtyHtml = renderToStaticMarkup(React.createElement(ItemCard, { item: missingQty, onChange() {}, onRemove() {} }));
    assert.match(qtyHtml, /<span class="sr-only">상품명 없는 품목 선택<\/span>/);
    assert.match(qtyHtml, /aria-label="상품명 없는 품목 상태"/);
    assert.match(qtyHtml, /수량<input[^>]*data-need-focus="amount"/);
    assert.doesNotMatch(qtyHtml, /단가[^<]*<span[^>]*>원<\/span><input[^>]*data-need-focus="amount"/);

    const missingPrice = { ...createManualItem('gmarket', '합성 단가 누락'), id: 'p1', quantity: 2, discountedUnitPrice: null, calculatedAmount: null };
    const priceHtml = renderToStaticMarkup(React.createElement(ItemCard, { item: missingPrice, onChange() {}, onRemove() {} }));
    assert.doesNotMatch(priceHtml, /수량<input[^>]*data-need-focus="amount"/);
    assert.match(priceHtml, /단가[^<]*<span[^>]*>원<\/span><input[^>]*data-need-focus="amount"/);

    assert.equal(typeof EmptyDraftsNotice, 'function', '품목이 0개 남았을 때의 안내 컴포넌트가 있어야 한다');
    const emptyDraftsHtml = renderToStaticMarkup(React.createElement(EmptyDraftsNotice, { onClose() {} }));
    assert.match(emptyDraftsHtml, /가져올 품목이 없습니다/);
    assert.match(emptyDraftsHtml, />분석 결과 닫기<\/button>/);
  } finally {
    await server.close();
  }
});

test('여러 쇼핑몰을 순서대로 가져오는 안내와 혼합 쇼핑몰 경고를 명확히 표시한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { PurchaseRequest, MixedShopNotice } = await server.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx');
    const pageHtml = renderToStaticMarkup(React.createElement(PurchaseRequest));
    const tabs = pageHtml.match(/<ol class="stage-tabs"[\s\S]*?<\/ol>/)?.[0] ?? '';
    assert.match(tabs, /aria-current="step"[^>]*>① 담기</);
    assert.match(tabs, /<button[^>]*disabled=""[^>]*>② 보내기</, '담은 물품이 없으면 보내기로 갈 수 없다');
    assert.equal((tabs.match(/<li>/g) ?? []).length, 2);
    const importSection = pageHtml.match(/<section class="panel import-panel"[\s\S]*?<\/section>/)?.[0] ?? '';
    assert.equal((importSection.match(/<textarea /g) ?? []).length, 1, '붙여넣기 영역에는 장바구니 입력칸 하나만 있어야 한다');
    assert.doesNotMatch(importSection, /링크 확인용 붙여넣기/);

    // #cart-input은 붙여넣은 글을 칸에 넣지 않고 바로 분석한다. 글이 없으면 기본 동작을 막지 않는다.
    let tree;
    const Harness = () => { tree = PurchaseRequest(); return tree; };
    renderToStaticMarkup(React.createElement(Harness));
    const findCartInput = node => {
      if (Array.isArray(node)) return node.map(findCartInput).find(Boolean);
      if (!React.isValidElement(node)) return undefined;
      if (node.type === 'textarea' && node.props.id === 'cart-input') return node;
      return findCartInput(node.props.children);
    };
    const cartInput = findCartInput(tree);
    assert.ok(cartInput, '#cart-input textarea가 있어야 한다');
    assert.equal(typeof cartInput.props.onPaste, 'function');
    let prevented = false;
    cartInput.props.onPaste({
      preventDefault() { prevented = true; },
      clipboardData: { getData: type => type === 'text/html' ? '<a href="https://item.gmarket.co.kr/Item?goodscode=123">합성</a>' : '합성' },
    });
    assert.equal(prevented, true, '붙여넣은 글은 바로 분석한다');
    prevented = false;
    cartInput.props.onPaste({ preventDefault() { prevented = true; }, clipboardData: { getData: () => '' } });
    assert.equal(prevented, false);

    assert.equal(typeof MixedShopNotice, 'function', '혼합 쇼핑몰 안내 컴포넌트가 있어야 한다');
    const mixedInput = [
      '[합성문구 이동](https://minishop.gmarket.co.kr/synthetic)',
      '상품명 [합성 공책](https://item.gmarket.co.kr/Item?goodscode=100001)',
      '상품수량 1개',
      '12,000원',
      'YES24 장바구니',
      '상품명 [합성 도서](https://www.yes24.com/Product/Goods/200002)',
      '수량 1개 15,000원',
    ].join('\n');
    const analyzed = analyzeCart(mixedInput, { importBatchId: 'synth-mix', importedAt: '2026-12-01T00:00:00.000Z' });
    assert.equal(analyzed.detection.status, 'mixed');

    const withExisting = renderToStaticMarkup(React.createElement(MixedShopNotice, {
      detection: analyzed.detection, existingItemCount: 2, onEditInput() {}, onClearInput() {},
    }));
    assert.match(withExisting, /role="alert"/);
    assert.match(withExisting, /여러 쇼핑몰 내용이 함께 들어 있어 한 번에 분석하지 않았습니다/);
    assert.match(withExisting, /함께 감지된 쇼핑몰:.*G마켓/);
    assert.match(withExisting, /함께 감지된 쇼핑몰:.*YES24/);
    assert.match(withExisting, /이미 담아둔 품목 2개와 현재 입력란의 내용은 그대로 유지했습니다/);
    assert.match(withExisting, /입력란에서 직접 정리하기/);
    assert.match(withExisting, /입력란 비우고 새로 붙여넣기/);

    const withoutExisting = renderToStaticMarkup(React.createElement(MixedShopNotice, {
      detection: analyzed.detection, existingItemCount: 0, onEditInput() {}, onClearInput() {},
    }));
    assert.match(withoutExisting, /현재 입력란의 내용은 지우지 않고 그대로 두었습니다/);
    assert.doesNotMatch(withoutExisting, /이미 담아둔 품목/);

    const { AnalysisFailureNotice } = await server.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx');
    assert.equal(typeof AnalysisFailureNotice, 'function', '분석 실패 알림 컴포넌트가 있어야 한다');
    const unsupportedHtml = renderToStaticMarkup(React.createElement(AnalysisFailureNotice, { status: 'unsupported' }));
    assert.match(unsupportedHtml, /role="alert"/);
    assert.match(unsupportedHtml, /지원하지 않는 쇼핑몰입니다/);
    const uncertainHtml = renderToStaticMarkup(React.createElement(AnalysisFailureNotice, { status: 'uncertain' }));
    assert.match(uncertainHtml, /role="alert"/);
    assert.match(uncertainHtml, /쇼핑몰을 확실히 판별하지 못했습니다/);
  } finally {
    await server.close();
  }
});
