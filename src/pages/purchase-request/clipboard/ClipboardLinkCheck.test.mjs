// 합성 클립보드 진단 결과로 화면 안내 문구와 재확인 표시를 검증한다. 실제 쇼핑몰 원문은 사용하지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { inspectClipboard } from '../../../clipboard/inspect.ts';
import {
  clearAwaitingPaste, EMPTY_CLIPBOARD_CHECK, handleCartTextChange, recordPasteInspection,
} from './clipboard-state.ts';

async function load() {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false },
    appType: 'custom',
  });
  const mod = await server.ssrLoadModule('/src/pages/purchase-request/clipboard/ClipboardLinkCheck.tsx');
  return { server, mod };
}

test('클립보드 진단 결과는 빈 복사·지원 외 링크·재확인 횟수를 구분해 안내한다', async () => {
  const { server, mod } = await load();
  try {
    assert.equal(typeof mod.ClipboardInspectionResult, 'function', '진단 결과 표시 컴포넌트가 있어야 한다');

    // 1. 글자와 서식이 모두 없는 빈 붙여넣기 (예: 이미지만 복사)
    const empty = inspectClipboard('', '');
    const emptyHtml = renderToStaticMarkup(React.createElement(mod.ClipboardInspectionResult, { result: empty, count: 1 }));
    assert.match(emptyHtml, /확인 1회/);
    assert.match(emptyHtml, /복사된 글자와 서식이 모두 없습니다/);
    assert.doesNotMatch(emptyHtml, /이번 복사에는 서식이 없습니다/);

    // 2. 일반 텍스트만 있고 서식이 없는 붙여넣기 (연속 2회차)
    const plainOnly = inspectClipboard('합성 상품 10,000원', '');
    const plainHtml = renderToStaticMarkup(React.createElement(mod.ClipboardInspectionResult, { result: plainOnly, count: 2 }));
    assert.match(plainHtml, /확인 2회/);
    assert.match(plainHtml, /이번 복사에는 서식이 없습니다/);
    assert.doesNotMatch(plainHtml, /복사된 글자와 서식이 모두 없습니다/);

    // 3. 서식에 링크는 있으나 지원·준비 대상 쇼핑몰 링크가 0개인 경우
    const otherLinks = inspectClipboard('합성 링크', '<a href="https://example.test/item/1">합성</a>');
    const otherHtml = renderToStaticMarkup(React.createElement(mod.ClipboardInspectionResult, { result: otherLinks, count: 3 }));
    assert.match(otherHtml, /확인 3회/);
    assert.match(otherHtml, /지원·준비 대상 쇼핑몰 주소와 일치하는 링크가 없습니다/);

    // 4. 지원 쇼핑몰 링크가 있는 경우에는 지원 외 링크 안내를 보이지 않는다
    const matched = inspectClipboard('합성 상품', '<a href="https://www.11st.co.kr/products/123">합성</a>');
    const matchedHtml = renderToStaticMarkup(React.createElement(mod.ClipboardInspectionResult, { result: matched, count: 4 }));
    assert.match(matchedHtml, /확인 4회/);
    assert.doesNotMatch(matchedHtml, /지원·준비 대상 쇼핑몰 주소와 일치하는 링크가 없습니다/);
    assert.doesNotMatch(matchedHtml, /현재 진단 기준과 일치하는 상품 주소 형식은 찾지 못했습니다/);

    // 5. 지원 쇼핑몰 링크는 있으나 알려진 상품 후보가 0개인 경우 (예: 미등록 경로·판매처/메뉴 링크)
    const linksWithoutProducts = inspectClipboard(
      '합성 G마켓 장바구니',
      '<a href="https://www.gmarket.co.kr/">홈</a><a href="https://minishop.gmarket.co.kr/synthetic">판매처</a><a href="https://cart.gmarket.co.kr/synthetic">장바구니</a>',
    );
    assert.equal(linksWithoutProducts.status, 'inspected');
    assert.equal(linksWithoutProducts.shops.gmarket.links, 3);
    assert.equal(linksWithoutProducts.shops.gmarket.products, 0);
    const noProductHtml = renderToStaticMarkup(React.createElement(mod.ClipboardInspectionResult, { result: linksWithoutProducts, count: 5 }));
    assert.match(noProductHtml, /확인 5회/);
    assert.match(noProductHtml, /마지막 붙여넣기 기준/);
    assert.match(noProductHtml, /G마켓: 링크 3개 · 상품 후보 0개/);
    assert.match(noProductHtml, /쇼핑몰 링크는 복사되었지만 현재 진단 기준과 일치하는 상품 주소 형식은 찾지 못했습니다/);
    assert.match(noProductHtml, /구매 목록 붙여넣기·분석은 이 결과와 관계없이 평소처럼 사용할 수 있습니다/);
    assert.match(noProductHtml, /G마켓·11번가·YES24도 주소 형식이 다르면 0개로 표시될 수 있고/);
    assert.doesNotMatch(noProductHtml, /이번 복사에는 서식이 없습니다/);
    assert.doesNotMatch(noProductHtml, /지원·준비 대상 쇼핑몰 주소와 일치하는 링크가 없습니다/);

    // 6. ClipboardLinkCheck는 별도 textarea 없이 마지막 붙여넣기 기준 결과와 비자동 연결 안내만 표시한다
    const idleHtml = renderToStaticMarkup(React.createElement(mod.ClipboardLinkCheck, {
      result: null, count: 0, onClear() {},
    }));
    assert.doesNotMatch(idleHtml, /<textarea/);
    assert.match(idleHtml, /위의 장바구니 붙여넣기 칸에/);
    assert.match(idleHtml, /상품명이 같은 품목에만 연결되어 품의 메시지에 담기며, 원문 서식은 저장·전송하지 않습니다/);
    assert.doesNotMatch(idleHtml, /확인 결과 지우기/);

    const activeHtml = renderToStaticMarkup(React.createElement(mod.ClipboardLinkCheck, {
      result: matched, count: 1, onClear() {},
    }));
    assert.doesNotMatch(activeHtml, /<textarea/);
    assert.match(activeHtml, /마지막 붙여넣기 기준/);
    assert.match(activeHtml, /확인 결과 지우기/);
  } finally {
    await server.close();
  }
});

test('붙여넣기 직후 기본 텍스트 삽입은 진단 결과를 유지하고 이후 직접 편집·비우기는 오래된 결과를 지운다', () => {
  const inspected = inspectClipboard('합성 상품', '<a href="https://item.gmarket.co.kr/Item?goodscode=12345">합성</a>');
  // 1. onPaste 직후 onChange(브라우저 기본 텍스트 삽입)는 결과 유지
  const pasted = recordPasteInspection(EMPTY_CLIPBOARD_CHECK, inspected);
  assert.equal(pasted.count, 1);
  assert.equal(pasted.result?.status, 'inspected');
  assert.doesNotMatch(JSON.stringify(pasted), /goodscode|12345|합성/);
  const afterInsert = handleCartTextChange(pasted, '합성 상품');
  assert.equal(afterInsert.result, inspected);
  assert.equal(afterInsert.count, 1);

  // 1-2. 반복 붙여넣기(onPaste -> onChange) 시 마지막 붙여넣기 결과와 횟수(2회)로 갱신·유지된다
  const secondInspected = inspectClipboard('합성 상품 2', '');
  const pastedTwice = recordPasteInspection(afterInsert, secondInspected);
  const afterSecondInsert = handleCartTextChange(pastedTwice, '합성 상품\n합성 상품 2');
  assert.equal(afterSecondInsert.result, secondInspected);
  assert.equal(afterSecondInsert.count, 2);

  // 2. 이후 사용자가 직접 수정하면 오래된 결과를 없앤다
  const afterEdit = handleCartTextChange(afterSecondInsert, '합성 상품\n합성 상품 2 수정');
  assert.equal(afterEdit.result, null);
  assert.equal(afterEdit.count, 0);

  // 3. 텍스트 없는 붙여넣기(이미지 복사 등)는 후속 onChange가 안 생길 수 있으므로
  //    키 입력 없이 컨텍스트 메뉴 편집 등으로 첫 onChange가 바로 와도 이전 결과를 남기지 않는다
  const imagePaste = recordPasteInspection(EMPTY_CLIPBOARD_CHECK, inspectClipboard('', ''));
  assert.equal(imagePaste.awaitingPasteChange, false);
  const afterContextEdit = handleCartTextChange(imagePaste, '컨텍스트 메뉴 편집');
  assert.equal(afterContextEdit.result, null);

  // 3-2. 일반 텍스트가 있는 붙여넣기라도 onChange 없이 끝난 뒤 clearAwaitingPaste가 실행되면 첫 편집에서 결과를 지운다
  const sameTextPaste = recordPasteInspection(EMPTY_CLIPBOARD_CHECK, inspected);
  assert.equal(sameTextPaste.awaitingPasteChange, true);
  const afterTurnEnd = clearAwaitingPaste(sameTextPaste);
  assert.equal(handleCartTextChange(afterTurnEnd, '컨텍스트 메뉴 수정').result, null);

  // 4. 입력란이 비워지면 즉시 결과를 없앤다
  const pastedAgain = recordPasteInspection(EMPTY_CLIPBOARD_CHECK, inspected);
  assert.equal(handleCartTextChange(pastedAgain, '').result, null);
});
