// 모든 품목·업체·예산은 합성 자료다. 목록 안에서 예산과 배송비를 입력하는 UI 조각을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';
import { pendingInputs, sameSellerUngrouped, shippingStateOf } from './inline-state.ts';
import { deriveCartShipping, reviewShippingGroups } from '../../../domain/shipping/index.ts';

const base = (name, over = {}) => ({ ...createManualItem('gmarket', name), seller: '합성업체', quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, ...over });
const group = (id, itemIds, over = {}) => ({ id, shop: 'gmarket', seller: '합성업체', itemIds, displayedFee: 3000, freeShippingThreshold: null, expectedFee: null, confirmedFee: null, confirmedAt: null, budgetId: null, ...over });

test('입력 필요 계산은 선택 품목의 예산 미지정과 deriveCartShipping이 남긴 배송비만 센다', () => {
  const a = base('합성 A', { id: 'a', budgetId: 'b1', budgetName: '합성 예산', shippingGroupId: 'g1' });
  const b = base('합성 B', { id: 'b', budgetId: 'b1', budgetName: '합성 예산', shippingGroupId: 'g1' });
  const c = base('합성 C', { id: 'c' });
  const off = base('합성 선택 해제', { id: 'off', selected: false });
  const items = [a, b, c, off];
  // 파서 그룹 g1은 표시 배송비가 있어 자동 확인되고, 그룹 없는 c만 입력이 필요하다.
  const derived = deriveCartShipping([group('g1', ['a', 'b'])], items, []);
  const pending = pendingInputs(items, derived.pending);
  assert.deepEqual(pending.budgetItemIds, ['c']);
  assert.deepEqual(pending.shippingKeys, ['c']);
  assert.equal(pending.total, 2);
  assert.equal(pendingInputs([off], []).total, 0);
  const state = shippingStateOf(derived);
  assert.ok(state.autoGroups.has('g1'));
  assert.ok(state.pendingItems.has('c'));
});

test('표시 배송비가 없는 그룹은 입력 필요로 남는다', () => {
  const a = base('합성 A', { id: 'a', shippingGroupId: 'g1' });
  const derived = deriveCartShipping([group('g1', ['a'], { displayedFee: null })], [a], []);
  const pending = pendingInputs([a], derived.pending);
  assert.deepEqual(pending.shippingKeys, ['g1']);
  assert.equal(shippingStateOf(derived).pendingByGroup.get('g1'), 'no-fee');
});

test('같은 업체 묶음 후보는 같은 쇼핑몰·판매업체이고 그룹 없는 품목만 포함한다', () => {
  const a = base('합성 A', { id: 'a' });
  const b = base('합성 B', { id: 'b' });
  const otherSeller = base('합성 다른 업체', { id: 'c', seller: '다른업체' });
  const otherShop = base('합성 다른 몰', { id: 'd', shop: 'yes24' });
  const unknown1 = base('합성 미확인 1', { id: 'e', seller: null });
  const unknown2 = base('합성 미확인 2', { id: 'f', seller: null });
  const grouped = base('합성 그룹', { id: 'g', shippingGroupId: 'g1' });
  const items = [a, b, otherSeller, otherShop, unknown1, unknown2, grouped];
  assert.deepEqual(sameSellerUngrouped(items, a).map(i => i.id), ['a', 'b']);
  assert.deepEqual(sameSellerUngrouped(items, unknown1).map(i => i.id), ['e']);
  assert.deepEqual(sameSellerUngrouped(items, grouped).map(i => i.id), []);
});

async function load() {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  const mod = await server.ssrLoadModule('/src/pages/purchase-request/inline/InlineSetup.tsx');
  return { server, mod };
}

test('품목 안 예산 칸과 분할 버튼은 품목별 이름으로 구분된다', async () => {
  const { server, mod } = await load();
  try {
    const item = base('합성 필기구', { id: 'p1', quantity: 3 });
    const html = renderToStaticMarkup(React.createElement(mod.InlineBudget, { item, recentBudgets: [{ id: 'r', name: '합성 최근' }], favoriteBudgets: [], onAssignBudget() {}, onSplitItem() { return { ok: true }; }, onClearSplit() {} }));
    assert.match(html, /aria-label="합성 필기구 예산"/);
    assert.match(html, /data-need-focus="budget"/);
    assert.match(html, /aria-label="합성 필기구 수량 분할"/);
    assert.match(html, /합성 최근/);
    const child = { ...item, id: 'p2', parentItemId: 'p1', budgetId: 'b', budgetName: '합성 예산' };
    const childHtml = renderToStaticMarkup(React.createElement(mod.InlineBudget, { item: child, recentBudgets: [], favoriteBudgets: [], onAssignBudget() {}, onSplitItem() { return { ok: true }; }, onClearSplit() {} }));
    assert.match(childHtml, /분할 해제/);
    assert.doesNotMatch(childHtml, /data-need-focus/);
  } finally { await server.close(); }
});

test('배송비는 자동 입력은 조용히, 입력이 필요한 곳만 강조해 보여 준다', async () => {
  const { server, mod } = await load();
  try {
    const noop = () => ({ ok: true, groupId: 'x' });
    const make = (item, items, groups = [], confirmations = []) => {
      const derived = deriveCartShipping(groups, items, confirmations);
      const derivedItem = derived.items.find(entry => entry.id === item.id);
      return renderToStaticMarkup(React.createElement(mod.InlineShipping, {
        item: derivedItem, items: derived.items, groups, rawGroups: groups, review: reviewShippingGroups(groups, derived.items, derived.confirmations),
        state: shippingStateOf(derived), onCreate: noop, onRemove() {}, onConfirm() { return { ok: true }; }, onClear() {},
      }));
    };
    const a = base('합성 A', { id: 'a' });
    const b = base('합성 B', { id: 'b' });
    const split = base('합성 분할 행', { id: 's', parentItemId: 'parent' });
    // 배송 정보 없음 -> 입력 필요(강조)
    const single = make(a, [a]);
    assert.match(single, /배송 정보 없음 · 입력 필요/);
    assert.match(single, /합성 A 배송비 입력/);
    assert.match(single, /data-need-focus="shipping"/);
    assert.doesNotMatch(single, /묶어/);
    const bundle = make(a, [a, b]);
    assert.match(bundle, /합성 A 이 품목만 배송비 입력/);
    assert.match(bundle, /같은 업체 2개 묶어 배송비 입력/);
    // 분할 행
    const splitHtml = make(split, [split]);
    assert.match(splitHtml, /수량 분할된 품목은 배송비를 따로 입력할 수 없습니다/);
    assert.doesNotMatch(splitHtml, /<button[^>]*배송비 입력/);
    // 무료배송 표시: 자동 0원, 입력 요구 없음
    const free = base('합성 무료', { id: 'f', shippingType: 'free', displayedShippingFee: 0 });
    const freeHtml = make(free, [free]);
    assert.match(freeHtml, /장바구니 표시 무료배송 · 자동 0원/);
    assert.match(freeHtml, /합성 무료 배송비 수정/);
    assert.doesNotMatch(freeHtml, /data-need-focus/);
    // 파서 그룹 표시 배송비: 자동 입력
    const grouped = base('합성 그룹', { id: 'g', shippingGroupId: 'g1', budgetId: 'b', budgetName: '합성 예산' });
    const autoHtml = make(grouped, [grouped], [group('g1', ['g'])]);
    assert.match(autoHtml, /장바구니 표시 3,000원 자동 입력/);
    assert.match(autoHtml, /aria-expanded="false"/);
    assert.doesNotMatch(autoHtml, /data-need-focus/);
    // 표시 배송비 없는 그룹: 입력 필요
    const pendingHtml = make(grouped, [grouped], [group('g1', ['g'], { displayedFee: null })]);
    assert.match(pendingHtml, /배송비 표시 없음 · 입력 필요/);
    assert.match(pendingHtml, /data-need-focus="shipping"/);
    // 무료 조건(50,000원 이상)이 있고 금액 합이 조건에 못 미치면 입력 필요, 사유를 문구로 알린다
    const thr = base('합성 조건 품목', { id: 't', shippingGroupId: 'g9', budgetId: 'b', budgetName: '합성 예산', calculatedAmount: 20000 });
    const thrHtml = make(thr, [thr], [group('g9', ['t'], { displayedFee: null, freeShippingThreshold: 50000 })]);
    assert.doesNotMatch(thrHtml, /배송비 표시 없음/);
    assert.ok(thrHtml.includes('무료 조건(50,000원 이상) 미충족 · 배송비 입력 필요'));
    assert.match(thrHtml, /data-need-focus="shipping"/);
    // 수동 그룹만 해제 버튼
    const manualItem = { ...a, shippingGroupId: 'manual-ship:k' };
    const manual = make(manualItem, [manualItem], [group('manual-ship:k', ['a'], { displayedFee: null })]);
    assert.match(manual, /직접 입력 배송 그룹 해제/);
    assert.doesNotMatch(autoHtml, /배송 그룹 해제/);
  } finally { await server.close(); }
});

test('사용자가 확정한 배송비는 자동 값으로 되돌리는 버튼을 준다', async () => {
  const { server, mod } = await load();
  try {
    const item = base('합성 그룹', { id: 'g', shippingGroupId: 'g1', budgetId: 'b', budgetName: '합성 예산' });
    const groups = [group('g1', ['g'])];
    const first = deriveCartShipping(groups, [item], []);
    const basis = first.confirmations.find(entry => entry.groupId === 'g1').basis;
    const confirmations = [{ groupId: 'g1', fee: 2500, budgetId: 'b', confirmedAt: '2026-01-01T00:00:00.000Z', basis }];
    const derived = deriveCartShipping(groups, [item], confirmations);
    const html = renderToStaticMarkup(React.createElement(mod.InlineShipping, {
      item, items: derived.items, groups, rawGroups: groups, review: reviewShippingGroups(groups, derived.items, derived.confirmations),
      state: shippingStateOf(derived), onCreate() { return { ok: true, groupId: 'x' }; }, onRemove() {}, onConfirm() { return { ok: true }; }, onClear() {},
    }));
    assert.match(html, /배송비 확정 2,500원/);
    assert.match(html, /자동 값으로 되돌리기/);
  } finally { await server.close(); }
});

test('입력 필요 요약은 예산·배송비 개수와 이동 버튼을 보여 준다', async () => {
  const { server, mod } = await load();
  try {
    const html = renderToStaticMarkup(React.createElement(mod.InputProgress, { budgetCount: 2, shippingCount: 1 }));
    assert.match(html, /입력 필요 3건/);
    assert.match(html, /예산 미지정 2개/);
    assert.match(html, /배송비 입력 필요 1곳/);
    assert.match(html, /다음 입력 필요 항목으로/);
    const done = renderToStaticMarkup(React.createElement(mod.InputProgress, { budgetCount: 0, shippingCount: 0 }));
    assert.match(done, /입력이 모두 끝났습니다/);
    assert.doesNotMatch(done, /다음 입력 필요 항목으로/);
  } finally { await server.close(); }
});
