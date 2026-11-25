// 복사 결과와 다음 할 일 안내를 확인한다. 입력은 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { buildSteps } from '../inline/inline-state.ts';
import { copyNotice, SEND_GUIDE } from './send-guide.ts';

const guide = '복사한 메시지를 쿨메신저에서 품의 담당자에게 붙여넣어 보내 주세요.';

test('복사 성공과 실패 알림 모두 품의 담당자에게 보내라고 안내한다', () => {
  assert.equal(SEND_GUIDE, guide);
  assert.equal(copyNotice(true), `품의 메시지를 복사했습니다. ${guide}`);
  assert.equal(copyNotice(false), `미리보기에서 메시지를 직접 선택해 복사해 주세요. ${guide}`);
});

test('진행 단계의 복사 설명도 품의 담당자를 받는 사람으로 알린다', () => {
  const steps = buildSteps({ hasAnalysis: false, draftCount: 0, itemCount: 1, selectedCount: 1, budgetPending: 0, amountPending: 0, shippingPending: 0, shippingDeferred: 0, canCopy: true });
  assert.match(steps.at(-1).detail, /품의 담당자에게/);
});

test('복사한 메시지가 지금 메시지와 같을 때만 결과를 보이고, 알림 영역은 항상 있다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { CopyResult } = await server.ssrLoadModule('/src/pages/purchase-request/send/CopyResult.tsx');
    const html = (copy, message) => renderToStaticMarkup(React.createElement(CopyResult, { copy, message }));
    const ok = html({ ok: true, text: '합성 메시지' }, '합성 메시지');
    assert.match(ok, /role="status"/);
    assert.match(ok, /✓ 복사했어요/);
    assert.ok(ok.includes(guide));
    assert.doesNotMatch(ok, /보냈|전송/);

    const failed = html({ ok: false, text: '합성 메시지' }, '합성 메시지');
    assert.match(failed, /직접 선택해 복사해 주세요/);
    assert.ok(failed.includes(guide));
    assert.doesNotMatch(failed, /복사했어요/);

    for (const empty of [html(null, '합성 메시지'), html({ ok: true, text: '옛 메시지' }, '합성 메시지'), html({ ok: true, text: '' }, '')]) {
      assert.match(empty, /^<div[^>]*role="status"[^>]*><\/div>$/);
    }
  } finally { await server.close(); }
});
