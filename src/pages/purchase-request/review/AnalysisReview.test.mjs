// 모든 품목은 합성 자료다. 담기 전 분석 결과의 확인 안내를 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';

const item = (id, warnings = [], selected = true) => ({ ...createManualItem('elevenst', `합성 ${id}`), id, warnings, selected });
const selection = { code: 'selection', message: '합성 선택 확인' };

async function load() {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  const { AnalysisReview } = await server.ssrLoadModule('/src/pages/purchase-request/review/AnalysisReview.tsx').catch(async error => { await server.close(); throw error; });
  const html = props => renderToStaticMarkup(React.createElement(AnalysisReview, props));
  return { server, html };
}

test('확인할 품목 수와 품목으로 가는 링크, 분석 전체 알림을 보인다', async () => {
  const { server, html } = await load();
  try {
    const drafts = [item('a', [selection]), item('b', [selection], false), item('c', [{ code: 'quantity', message: '합성 수량' }]), item('d')];
    const warnings = [{ code: 'subtotal', message: '합성 합계 차이' }, { code: 'boundary', message: '합성 잘린 행' }];
    const markup = html({ drafts, warnings });
    assert.match(markup, /담기 전에 확인해 주세요/);
    assert.match(markup, /확인할 품목 3개/);
    assert.match(markup, /선택 확인 2개/);
    assert.match(markup, /분석 전체 알림 2건/);
    // 알림이 많아도 목록을 밀어내지 않게 상자 안에서 스크롤하며 키보드로 닿는다.
    assert.match(markup, /<ul class="review-warnings" tabindex="0" aria-label="분석 전체 알림 목록">/);
    assert.match(markup, /<a [^>]*href="#review-a"[^>]*>합성 a<\/a>/);
    assert.match(markup, /href="#review-c"/);
    assert.doesNotMatch(markup, /href="#review-d"|role="alert"/);
    assert.match(markup, /담지 않음/);
    // 빠진 상품 가능성이 있는 알림을 먼저 보인다.
    assert.ok(markup.indexOf('합성 잘린 행') < markup.indexOf('합성 합계 차이'));
    assert.match(markup, /빠진 상품 확인/);
  } finally { await server.close(); }
});

test('확인할 것이 없으면 아무것도 보이지 않고, 품목 없이 알림만 있어도 보인다', async () => {
  const { server, html } = await load();
  try {
    assert.equal(html({ drafts: [item('a')], warnings: [] }), '');
    const only = html({ drafts: [], warnings: [{ code: 'boundary', message: '합성 품목 없음' }] });
    assert.match(only, /분석 전체 알림 1건/);
    assert.doesNotMatch(only, /확인할 품목/);
  } finally { await server.close(); }
});
