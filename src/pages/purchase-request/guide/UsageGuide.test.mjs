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
      '쇼핑몰 장바구니에서 내 상품만 선택해 배송비를 확인한 뒤 복사하세요.',
      '붙여넣고 내 품목만 담으세요.',
      '예산을 입력한 뒤 금액과 배송비를 확인하세요.',
      '메시지를 복사해 쿨메신저로 품의 담당자에게 직접 보내세요.',
    ]);
  } finally { await server.close(); }
});
