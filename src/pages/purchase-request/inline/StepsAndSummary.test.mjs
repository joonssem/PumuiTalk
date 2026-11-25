// 모든 품목·업체는 합성 자료다. 배송비 상태 요약과 진행 단계 표시를 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';
import { buildShippingSummary, buildSteps, shippingReasonTexts, shippingStateOf } from './inline-state.ts';
import { deriveCartShipping, reviewShippingGroups } from '../../../domain/shipping/index.ts';

const base = (name, over = {}) => ({ ...createManualItem('gmarket', name), seller: '합성업체', quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, budgetId: 'b', budgetName: '합성 예산', ...over });
const group = (id, itemIds, over = {}) => ({ id, shop: 'gmarket', seller: '합성업체', itemIds, displayedFee: 3000, freeShippingThreshold: null, expectedFee: null, confirmedFee: null, confirmedAt: null, budgetId: null, ...over });

test('배송비 요약은 자동 입력·무료 자동·정보 없음·입력 필요를 구분한다', () => {
  const a = base('합성 유료 A', { id: 'a', shippingGroupId: 'g1' });
  const b = base('합성 유료 B', { id: 'b', shippingGroupId: 'g1' });
  const free = base('합성 무료', { id: 'f', shippingType: 'free', displayedShippingFee: 0, seller: '무료업체' });
  const none = base('합성 정보 없음', { id: 'n', shippingType: 'unknown', seller: null });
  const noFee = base('합성 표시 없음', { id: 'm', shippingGroupId: 'g2', seller: '표시없는업체' });
  const groups = [group('g1', ['a', 'b']), group('g2', ['m'], { seller: '표시없는업체', displayedFee: null }), group('manual-ship:k', [], { displayedFee: null })];
  const items = [a, b, free, none, noFee];
  const derived = deriveCartShipping(groups, items, []);
  const review = reviewShippingGroups(groups, derived.items, derived.confirmations);
  const rows = buildShippingSummary(derived.items, groups, review, shippingStateOf(derived));
  const byKey = Object.fromEntries(rows.map(row => [row.key, row]));
  assert.equal(rows.length, 4);
  assert.equal(byKey.g1.itemCount, 2);
  assert.match(byKey.g1.display, /3,000원/);
  assert.equal(byKey.g1.status, 'auto');
  assert.match(byKey.g1.statusText, /자동 입력 3,000원/);
  assert.equal(byKey.f.status, 'auto');
  assert.match(byKey.f.statusText, /0원/);
  assert.equal(byKey.n.status, 'needs-input');
  assert.match(byKey.n.display, /배송 정보 없음/);
  assert.equal(byKey.n.seller, null);
  assert.equal(byKey.g2.status, 'needs-input');
  assert.match(byKey.g2.display, /표시 없음/);
  const thrItem = base('합성 조건', { id: 't', shippingGroupId: 'g9', calculatedAmount: 20000, seller: '조건업체' });
  const thrGroups = [group('g9', ['t'], { seller: '조건업체', displayedFee: null, freeShippingThreshold: 50000 })];
  const thrDerived = deriveCartShipping(thrGroups, [thrItem], []);
  const thrRows = buildShippingSummary(thrDerived.items, thrGroups, reviewShippingGroups(thrGroups, thrDerived.items, thrDerived.confirmations), shippingStateOf(thrDerived));
  assert.equal(thrRows[0].status, 'needs-input');
  assert.match(thrRows[0].statusText, /무료 조건 미충족/);
});

test('사용자가 확정한 값은 자동 입력과 다른 문구로 요약한다', () => {
  const a = base('합성 A', { id: 'a', shippingGroupId: 'g1' });
  const groups = [group('g1', ['a'])];
  const first = deriveCartShipping(groups, [a], []);
  const basis = first.confirmations.find(entry => entry.groupId === 'g1').basis;
  const user = [{ groupId: 'g1', fee: 2500, budgetId: 'b', confirmedAt: '2026-01-01T00:00:00.000Z', basis }];
  const derived = deriveCartShipping(groups, [a], user);
  const rows = buildShippingSummary(derived.items, groups, reviewShippingGroups(groups, derived.items, derived.confirmations), shippingStateOf(derived));
  assert.equal(rows[0].status, 'confirmed');
  assert.match(rows[0].statusText, /확정 2,500원/);
});

test('진행 단계는 첫 미완료 단계를 현재로 표시하고 남은 건수를 센다', () => {
  const start = buildSteps({ hasAnalysis: false, draftCount: 0, itemCount: 0, selectedCount: 0, budgetPending: 0, shippingPending: 0, canCopy: false });
  assert.deepEqual(start.map(step => step.status), ['current', 'todo', 'todo', 'todo', 'todo']);
  const analyzed = buildSteps({ hasAnalysis: true, draftCount: 3, itemCount: 0, selectedCount: 0, budgetPending: 0, shippingPending: 0, canCopy: false });
  assert.deepEqual(analyzed.map(step => step.status), ['done', 'current', 'todo', 'todo', 'todo']);
  assert.match(analyzed[1].detail, /3개/);
  const mid = buildSteps({ hasAnalysis: false, draftCount: 0, itemCount: 4, selectedCount: 4, budgetPending: 2, shippingPending: 3, canCopy: false });
  assert.deepEqual(mid.map(step => step.status), ['done', 'done', 'current', 'todo', 'todo']);
  assert.match(mid[2].detail, /2개/);
  assert.match(mid[3].detail, /3곳/);
  const ready = buildSteps({ hasAnalysis: false, draftCount: 0, itemCount: 4, selectedCount: 4, budgetPending: 0, shippingPending: 0, canCopy: true });
  assert.deepEqual(ready.map(step => step.status), ['done', 'done', 'done', 'done', 'current']);
  assert.ok(mid.every(step => step.label && step.id));
});

async function load() {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  return { server, mod: await server.ssrLoadModule('/src/pages/purchase-request/inline/InlineSetup.tsx') };
}

test('배송비 요약 표와 진행 단계 목록이 상태 문구와 이동 버튼을 가진다', async () => {
  const { server, mod } = await load();
  try {
    const rows = [
      { key: 'g1', seller: '합성업체', shopName: 'G마켓', itemCount: 2, display: '장바구니 표시 3,000원', status: 'auto', statusText: '자동 입력 3,000원' },
      { key: 'f', seller: '무료업체', shopName: 'G마켓', itemCount: 1, display: '배송 정보 없음', status: 'needs-input', statusText: '입력 필요' },
      { key: 'c', seller: '확정업체', shopName: 'G마켓', itemCount: 1, display: '장바구니 표시 2,500원', status: 'confirmed', statusText: '확정 2,500원' },
    ];
    const html = renderToStaticMarkup(React.createElement(mod.ShippingSummary, { rows }));
    assert.match(html, /배송비 한눈에 보기/);
    assert.match(html, /입력 필요 1곳/);
    assert.match(html, /자동 입력 3,000원/);
    assert.match(html, /확정 2,500원/);
    assert.match(html, /aria-label="무료업체 배송비 입력으로 이동"/);
    assert.match(html, /<caption/);
    const steps = buildSteps({ hasAnalysis: false, draftCount: 0, itemCount: 2, selectedCount: 2, budgetPending: 1, shippingPending: 2, canCopy: false });
    const rail = renderToStaticMarkup(React.createElement(mod.StepRail, { steps }));
    assert.match(rail, /aria-label="진행 단계"/);
    assert.match(rail, /aria-current="step"/);
    assert.match(rail, /예산/);
    assert.match(rail, /배송비 확인/);
    assert.match(rail, /메시지 복사/);
    assert.match(rail, /예산 미지정 1개/);
  } finally { await server.close(); }
});

test('묶음의 일부만 담은 배송비는 입력 필요가 아니라 확인 필요로 구분하고 상세 정리에도 사유를 보인다', async () => {
  const a = base('합성 첫째', { id: 'a', shippingGroupId: 'g1' });
  const b = base('합성 둘째', { id: 'b', shippingGroupId: 'g1', selected: false });
  const groups = [group('g1', ['a', 'b'])];
  const derived = deriveCartShipping(groups, [a, b], []);
  const state = shippingStateOf(derived);
  const rows = buildShippingSummary(derived.items, groups, reviewShippingGroups(groups, derived.items, derived.confirmations), state);
  assert.equal(rows[0].status, 'needs-input');
  assert.match(rows[0].statusText, /일부만 담음.*확인 필요/);

  const reasons = shippingReasonTexts(groups, state);
  assert.match(reasons.get('g1'), /묶음 일부만 담음 · 배송비 확인 필요/);

  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ShippingControls } = await server.ssrLoadModule('/src/pages/purchase-request/shipping/ShippingControls.tsx');
    const props = { groups, items: [a, b], reasons, onConfirm() { throw new Error('사용자 입력 없이 확정함'); }, onClear() {} };
    const html = renderToStaticMarkup(React.createElement(ShippingControls, props));
    assert.match(html, /묶음 일부만 담음 · 배송비 확인 필요/);
    assert.match(html, /참고 표시값.*3,000원/);
    assert.match(html, /배송비 확정<\/button>/);
    const done = renderToStaticMarkup(React.createElement(ShippingControls, { ...props, groups: [{ ...groups[0], confirmedFee: 3000 }] }));
    assert.doesNotMatch(done, /묶음 일부만 담음/);
  } finally { await server.close(); }
});
