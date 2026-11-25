import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { buildPurchaseMessage } from '../../messenger/index.ts';
import { createManualItem } from '../purchase-request/model.ts';

test('합성 수신 목록에 상태를 구분하고 상세에서 원문을 텍스트로 표시한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ApprovalManagement, ExportIssues } = await server.ssrLoadModule('/src/pages/approval-management/ApprovalManagement.tsx');
    const item = { ...createManualItem('yes24', '<합성 도서>'), budgetId: 'budget', budgetName: '합성 예산', shippingGroupId: 'ship-a' };
    const second = { ...createManualItem('yes24', '합성 도서 2'), shippingGroupId: 'ship-b' };
    const group = { shop: 'yes24', freeShippingThreshold: null, expectedFee: null, confirmedAt: null };
    const built = buildPurchaseMessage({ purpose: '합성 요청', requestId: 'TEST-PT5-01', items: [item, second], shippingGroups: [
      { ...group, id: 'ship-a', itemIds: [item.id], seller: '합성 업체 A', displayedFee: 0, confirmedFee: 0, budgetId: 'budget' },
      { ...group, id: 'ship-b', itemIds: [second.id], seller: null, displayedFee: 3000, confirmedFee: null, budgetId: null },
    ] });
    assert.ok(built.ok);
    const record = (messageKey, title, body, receivedAt = null) => ({
      message: { sourceId: 'synthetic', messageKey, title, body }, receivedAt,
    });
    const html = renderToStaticMarkup(React.createElement(ApprovalManagement, { messages: [
      record('first', '(품의) 합성 요청', built.text),
      record('repeat', '(품의) 합성 요청', built.text, '2026-01-01T00:00:00Z'),
      record('review', null, built.text),
      record('first', '(품의) 같은 키', built.text),
      record('general', '합성 일반 제목', '합성 일반 본문'),
    ] }));
    for (const label of ['신규', '재전송', '검토 필요', '수신 시각 미확인', '수신 원문', '파싱 결과', '합성 예산', '내보내기 검토']) {
      assert.ok(html.includes(label), label);
    }
    assert.match(html, /&lt;합성 도서&gt;/);
    assert.match(html, /type="checkbox"/);
    assert.match(html, /처리 0\/2개/);
    assert.match(html, /내보내기 선택/);
    assert.match(html, /처리 완료/);
    assert.match(html, /미처리/);
    assert.match(html, /현재 장바구니와 대조/);
    assert.match(html, /아직 대조하지 않음/);
    assert.match(html, /<h2 [^>]*tabindex="-1"[^>]*>\(품의\) 합성 요청/);
    assert.match(html, /G1.*합성 업체 A.*확정 0원.*부담 예산 합성 예산/);
    assert.match(html, /G2.*미확인.*참고 3,000원.*부담 예산 미지정/);
    assert.doesNotMatch(html, /같은 키|합성 일반 제목|합성 일반 본문/);
    const review = renderToStaticMarkup(React.createElement(ApprovalManagement, { messages: [record('review', null, built.text)] }));
    assert.match(review, /제목이 비어 있어/);
    assert.match(review, /검토 내용 확인/);
    const sources = [
      { versionId: 'first', requestId: 'TEST-PT5-01', receivedAt: '미확인', title: '합성 첫 요청' },
      { versionId: 'repeat', requestId: 'TEST-PT5-01', receivedAt: '2026-01-01T00:00:00Z', title: '합성 재전송' },
    ];
    const issueMarkup = issues => renderToStaticMarkup(React.createElement(ExportIssues, {
      label: '합성 확인 사항', issues, sources, onOpen() {},
    }));
    const warning = issueMarkup([{ versionId: 'repeat', requestId: 'TEST-PT5-01', detail: '합성 경고' }]);
    assert.match(warning, /출처 요청번호 TEST-PT5-01 · 수신 시각 2026-01-01T00:00:00Z/);
    assert.match(warning, /요청 열기 · 합성 재전송/);
    assert.doesNotMatch(warning, /합성 첫 요청/);
    const duplicate = issueMarkup([{ requestId: 'TEST-PT5-01', detail: '같은 요청번호의 여러 버전' }]);
    assert.equal((duplicate.match(/<button/g) ?? []).length, 2);
    assert.match(duplicate, /수신 시각 미확인/);
    const global = issueMarkup([{ detail: '선택 품목 없음' }]);
    assert.match(global, /출처 요청번호 해당 없음/);
    assert.doesNotMatch(global, /<button/);
  } finally {
    await server.close();
  }
});
