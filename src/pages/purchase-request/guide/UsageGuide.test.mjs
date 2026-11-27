// 사용법 안내의 펼침 상태와 문구를 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { markGuideSeen, readGuideOpen, saveGuideOpen } from './usage-guide.ts';

const memory = () => { const values = new Map(); return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }; };

test('처음 방문에는 펼치고, 이후에는 마지막 상태를 따른다', () => {
  const storage = memory();
  assert.equal(readGuideOpen(() => storage), true);
  saveGuideOpen(() => storage, false);
  assert.equal(readGuideOpen(() => storage), false);
  saveGuideOpen(() => storage, true);
  assert.equal(readGuideOpen(() => storage), true);
});

test('방문을 기록하면 다음에는 접고, 이미 기억한 상태는 바꾸지 않는다', () => {
  const storage = memory();
  markGuideSeen(() => storage);
  assert.equal(readGuideOpen(() => storage), false);
  saveGuideOpen(() => storage, true);
  markGuideSeen(() => storage);
  assert.equal(readGuideOpen(() => storage), true);
});

test('저장소에 접근할 수 없어도 펼쳐서 동작한다', () => {
  const denied = () => { throw new Error('합성 접근 거부'); };
  assert.equal(readGuideOpen(denied), true);
  assert.doesNotThrow(() => saveGuideOpen(denied, false));
  assert.doesNotThrow(() => markGuideSeen(denied));
});

test('안내는 네 단계를 예산 입력 뒤 확인 순서로 보인다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { UsageGuide } = await server.ssrLoadModule('/src/pages/purchase-request/guide/UsageGuide.tsx');
    const html = renderToStaticMarkup(React.createElement(UsageGuide));
    assert.match(html, /<details[^>]* open=""/);
    assert.match(html, /<summary[^>]*>사용법 안내<\/summary>/);
    assert.match(html, /금액과 배송비는 담는 분이 확인해 주세요\. 장바구니에서 읽은 값을 함께 보여 드려요\./);
    assert.deepEqual([...html.matchAll(/<li>(.*?)<\/li>/g)].map(match => match[1]), [
      '쇼핑몰 장바구니에서 내 상품만 선택해 배송비를 확인한 뒤 복사하세요. 체크한 업체의 금액은 소계와 맞으면 확인 상태가 되고, 체크하지 않은 상품은 담은 뒤 하나씩 금액을 확인해야 해요. 필요한 상품을 체크하고 복사하면 확인이 줄어요.',
      '붙여넣고 내 품목만 담으세요. 분석 결과는 검색해서 고르고, 고칠 줄만 펼치세요. 담으면 입력란이 비워지니 다음 장바구니를 이어서 붙여넣으세요. 뺀 상품은 구매 목록의 ‘빼 둔 상품’에 남아요.',
      '예산을 입력한 뒤 금액과 배송비를 확인하세요. 상품 내용은 카드의 ‘상품 수정’에서 고쳐요.',
      '구매 목적을 쓰고 메시지를 복사해 쿨메신저로 품의 담당자에게 직접 보내세요.',
    ]);
    assert.match(html, /목록은 자동으로 저장하지 않아요\. 이어서 하려면 ‘초안 저장’을 눌러 주세요\./);
  } finally { await server.close(); }
});
