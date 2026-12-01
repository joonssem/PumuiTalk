// 모든 품목·업체·예산은 합성 자료다. 품목 카드의 예산·배송비 상태와 입력·확인 요약을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';
import { sameSellerUngrouped } from './inline-state.ts';
import { buildShippingCards } from '../shipping/shipping-cards.ts';
import { confirmShippingFee, deferShipping } from '../../../domain/shipping/index.ts';

const base = (name, over = {}) => ({ ...createManualItem('gmarket', name), seller: '합성업체', quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, ...over });
const group = (id, itemIds, over = {}) => ({ id, shop: 'gmarket', seller: '합성업체', itemIds, displayedFee: 3000, freeShippingThreshold: null, expectedFee: null, confirmedFee: null, confirmedAt: null, budgetId: null, ...over });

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
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

test('품목 안 예산 칸과 분할 버튼은 품목별 이름으로 구분되고 선택한 품목만 이동 대상이다', async () => {
  const { server, mod } = await load();
  try {
    const item = base('합성 필기구', { id: 'p1', quantity: 3 });
    const props = { recentBudgets: [{ id: 'r', name: '합성 최근' }], favoriteBudgets: [], onAssignBudget() {}, onSplitItem() { return { ok: true }; }, onClearSplit() {} };
    const html = render(mod.InlineBudget, { ...props, item });
    assert.match(html, /aria-label="합성 필기구 예산"/);
    assert.match(html, /data-need-focus="budget"/);
    assert.match(html, /data-todo="true"/);
    assert.match(html, /▲ 입력 필요/);
    assert.match(html, /aria-label="합성 필기구 수량 분할"/);
    assert.match(html, /합성 최근/);
    assert.doesNotMatch(render(mod.InlineBudget, { ...props, item: { ...item, selected: false } }), /data-need-focus/);
    const childHtml = render(mod.InlineBudget, { ...props, item: { ...item, id: 'p2', parentItemId: 'p1', budgetId: 'b', budgetName: '합성 예산' } });
    assert.match(childHtml, /분할 해제/);
    assert.doesNotMatch(childHtml, /data-need-focus/);
    const unnamed = base('', { id: 'p3', quantity: 2 });
    const unnamedBudget = render(mod.InlineBudget, { ...props, item: unnamed });
    assert.match(unnamedBudget, /aria-label="상품명 없는 품목 예산"/);
    assert.match(unnamedBudget, /aria-label="상품명 없는 품목 수량 분할"/);
    const unnamedChild = render(mod.InlineBudget, { ...props, item: { ...unnamed, id: 'p4', parentItemId: 'p3', budgetId: 'b', budgetName: '합성 예산' } });
    assert.match(unnamedChild, /aria-label="상품명 없는 품목 분할 해제"/);
  } finally { await server.close(); }
});

test('품목 카드는 배송비 상태 한 줄과 확인 카드로 가는 버튼만 둔다', async () => {
  const { server, mod } = await load();
  try {
    const item = base('합성 그룹', { id: 'g', shippingGroupId: 'g1', budgetId: 'b', budgetName: '합성 예산' });
    const groups = [group('g1', ['g'])];
    const line = (confirmations = [], deferrals = []) => render(mod.ItemShipping, { item, cards: buildShippingCards([item], groups, confirmations, deferrals) });
    const pending = line();
    assert.match(pending, /배송비 확인 전/);
    assert.match(pending, /data-todo="true"/);
    assert.match(pending, /aria-label="합성 그룹 배송비 확인하러 가기"/);
    assert.doesNotMatch(pending, /<input|자동 입력/);
    const confirmations = confirmShippingFee(groups, [item], [], { groupId: 'g1', fee: 3000, confirmedAt: '2026-11-25T00:00:00.000Z' }).confirmations;
    assert.match(line(confirmations), /✓ 직접 확인함 · 3,000원/);
    assert.match(line([], deferShipping(groups, [item], [], [], 'g1').deferrals), /담당자에게 맡김/);
    assert.equal(render(mod.ItemShipping, { item: { ...item, selected: false }, cards: [] }), '');
    const unnamedItem = base('', { id: 'g2', shippingGroupId: 'g2-grp', budgetId: 'b', budgetName: '합성 예산' });
    const unnamedShip = render(mod.ItemShipping, { item: unnamedItem, cards: buildShippingCards([unnamedItem], [group('g2-grp', ['g2'])], [], []) });
    assert.match(unnamedShip, /aria-label="상품명 없는 품목 배송비 확인하러 가기"/);
  } finally { await server.close(); }
});

const counts = (over = {}) => ({ itemCount: 3, budgetItemIds: ['a'], amountItemIds: ['a', 'b'], shippingKeys: ['g'], deferredKeys: [], input: 1, unchecked: 3, deferred: 0, ...over });
const clear = { budgetItemIds: [], amountItemIds: [], shippingKeys: [], input: 0, unchecked: 0 };

test('목록 위 요약은 입력 필요와 확인 전을 나누고 둘 다 0일 때만 끝났다고 한다', async () => {
  const { server, mod } = await load();
  try {
    const html = render(mod.InputProgress, { counts: counts() });
    assert.match(html, /입력 필요 1건/);
    assert.match(html, /확인 전 3건/);
    assert.match(html, /예산 미지정 1개/);
    assert.match(html, /상품금액 2개/);
    assert.match(html, /배송비 1곳/);
    assert.doesNotMatch(html, /모두 끝났/);
    assert.match(html, /data-state="todo"/);
    const onlyCheck = render(mod.InputProgress, { counts: counts({ budgetItemIds: [], input: 0 }) });
    assert.doesNotMatch(onlyCheck, /모두 끝났/);
    const done = render(mod.InputProgress, { counts: counts({ ...clear, deferredKeys: ['g'], deferred: 1 }) });
    assert.match(done, /입력과 확인이 모두 끝났어요/);
    assert.match(done, /담당자에게 맡김 1곳/);
    assert.match(done, /data-state="done"/);
    assert.match(done, /✓ 입력과 확인이 모두 끝났어요/);
    assert.doesNotMatch(done, /<button/);
  } finally { await server.close(); }
});

test('보내기 전 확인은 남은 항목으로 가는 링크를 보이고 그대로 보내도 된다고 알린다', async () => {
  const { server, mod } = await load();
  try {
    const html = render(mod.SendCheck, { counts: counts({ deferredKeys: ['d'], deferred: 1 }) });
    assert.match(html, /보내기 전 확인/);
    assert.match(html, /확인 전 3건이 있어요\. 그대로 보내도 담당자가 알 수 있어요\./);
    for (const text of ['예산 미지정 1개', '상품금액 확인 전 2개', '배송비 확인 전 1곳', '담당자에게 맡긴 배송비 1곳']) {
      assert.match(html, new RegExp(`<a [^>]*href="#[^"]+"[^>]*>${text}</a>`));
    }
    const inputOnly = render(mod.SendCheck, { counts: counts({ amountItemIds: [], shippingKeys: [], unchecked: 0 }) });
    assert.doesNotMatch(inputOnly, /모두 끝났|확인 전 0/);
    assert.match(inputOnly, /입력 필요 1건/);
    assert.match(html, /data-state="todo"/);
    assert.match(html, /▲ 보내기 전 확인/);
    const deferredOnly = render(mod.SendCheck, { counts: counts({ ...clear, deferredKeys: ['d'], deferred: 1 }) });
    assert.match(deferredOnly, /data-state="done"/);
    const done = render(mod.SendCheck, { counts: counts(clear) });
    assert.match(done, /data-state="done"/);
    assert.match(done, /✓ 보내기 전 확인/);
    assert.match(done, /입력과 확인이 모두 끝났어요/);
    assert.doesNotMatch(done, /<a /);
  } finally { await server.close(); }
});

test('진행 단계 목록은 4단계 상태 문구와 이동 버튼을 가진다', async () => {
  const { server, mod } = await load();
  try {
    const steps = [
      { id: 'import', label: '붙여넣기·분석', status: 'done', detail: '완료' },
      { id: 'add', label: '확인하고 담기', status: 'done', detail: '담은 품목 2개' },
      { id: 'check', label: '예산·금액·배송비 확인', status: 'current', detail: '입력 필요: 예산 1개 · 확인 전: 배송비 2곳' },
      { id: 'copy', label: '메시지 복사', status: 'todo', detail: '맨 아래에서 복사해 품의 담당자에게 직접 보내 주세요' },
    ];
    const rail = render(mod.StepRail, { steps });
    assert.match(rail, /aria-label="진행 단계"/);
    assert.match(rail, /단계 3\/4 · 예산·금액·배송비 확인/);
    assert.match(rail, /aria-current="step"/);
    assert.match(rail, /예산·금액·배송비 확인/);
    assert.match(rail, /예산 1개/);
  } finally { await server.close(); }
});
