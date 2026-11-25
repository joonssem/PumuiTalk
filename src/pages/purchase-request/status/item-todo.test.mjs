// 모든 품목은 합성 자료다. 품목 카드의 남은 항목 표시를 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem } from '../model.ts';
import { buildShippingCards } from '../shipping/shipping-cards.ts';
import { deferShipping, setFreeShippingConfirmed } from '../../../domain/shipping/index.ts';
import { itemTodo } from './item-todo.ts';

const item = (over = {}) => ({ ...createManualItem('gmarket', '합성 품목'), id: 'a', seller: '합성업체', quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000,
  shippingType: 'free', displayedShippingFee: 0, ...over });
const done = { budgetId: 'b', budgetName: '합성 예산', userVerified: true, shippingFeeConfirmed: true };
const cardOf = (row, deferrals = []) => buildShippingCards([row], [], [], deferrals)[0];

test('선택한 품목의 남은 입력과 확인을 이름으로 알린다', () => {
  const row = item();
  assert.deepEqual(itemTodo(row, cardOf(row)), { state: 'todo', todos: ['예산 입력 필요', '금액 확인 전', '배송비 확인 전'], deferred: false });
  const empty = item({ calculatedAmount: null, ...{ budgetId: 'b' } });
  assert.deepEqual(itemTodo(empty, cardOf(empty)).todos, ['금액 입력 필요', '배송비 확인 전']);
  const nameless = item({ productName: ' ' });
  assert.deepEqual(itemTodo(nameless).todos, ['상품명 입력 필요']);
});

test('끝낸 품목은 완료, 맡긴 배송비는 남은 항목에 넣지 않고 따로 알린다', () => {
  const row = item(done);
  assert.deepEqual(itemTodo(row, cardOf(row)), { state: 'done', todos: [], deferred: false });
  const waiting = item({ ...done, shippingFeeConfirmed: false });
  const deferrals = deferShipping([], [waiting], [], [], 'a').deferrals;
  assert.deepEqual(itemTodo(waiting, cardOf(waiting, deferrals)), { state: 'done', todos: [], deferred: true });
  assert.equal(setFreeShippingConfirmed([waiting], ['a'], true).ok, true);
});

test('선택을 해제한 품목은 강조하지 않는다', () => {
  assert.deepEqual(itemTodo(item({ selected: false })), { state: 'off', todos: [], deferred: false });
});

async function load() {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  const { ItemCard } = await server.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx').catch(async error => { await server.close(); throw error; });
  const html = props => renderToStaticMarkup(React.createElement(ItemCard, { onChange() {}, onRemove() {}, ...props }));
  return { server, html };
}

test('구매 목록 카드는 상단에 남은 항목 배지를 두고 상태를 글자와 속성으로 구분한다', async () => {
  const { server, html } = await load();
  try {
    const row = item();
    const todo = html({ item: row, todo: itemTodo(row, cardOf(row)) });
    assert.match(todo, /<article[^>]*data-state="todo"/);
    assert.match(todo, /남은 항목 3개/);
    for (const label of ['▲ 예산 입력 필요', '▲ 금액 확인 전', '▲ 배송비 확인 전']) assert.match(todo, new RegExp(label));
    assert.ok(todo.indexOf('남은 항목') < todo.indexOf('<input'), '배지는 입력 칸보다 위에 있다');
    assert.doesNotMatch(todo, /role="alert"|purchase-item-status/);

    const finished = html({ item: item(done), todo: { state: 'done', todos: [], deferred: true } });
    assert.match(finished, /data-state="done"/);
    assert.match(finished, /✓ 확인 완료/);
    assert.match(finished, /배송비는 담당자에게 맡김/);
    assert.doesNotMatch(finished, /▲/);

    const off = html({ item: item({ selected: false }), todo: itemTodo(item({ selected: false })) });
    assert.match(off, /data-state="off"/);
    assert.match(off, /선택 안 함/);
    assert.doesNotMatch(off, /▲/);
  } finally { await server.close(); }
});

test('담기 전 카드는 파서 경고를 상단에 올리고 선택 확인을 글자로 알린다', async () => {
  const { server, html } = await load();
  try {
    const warnings = [{ code: 'selection', message: '합성 선택 확인 문구' }, { code: 'price', message: '합성 금액 문구' }];
    const picked = html({ item: item({ warnings }), review: true });
    assert.match(picked, /<article[^>]*id="review-a"[^>]*data-state="review"|<article[^>]*data-state="review"[^>]*id="review-a"/);
    assert.match(picked, /▲ 선택 확인/);
    assert.match(picked, /▲ 금액 확인/);
    assert.match(picked, /담을 품목/);
    assert.ok(picked.indexOf('합성 선택 확인 문구') < picked.indexOf('상품명'));
    assert.equal(picked.split('합성 선택 확인 문구').length, 2, '경고 문구는 한 번만 보인다');
    assert.match(html({ item: item({ warnings, selected: false }), review: true }), /담지 않음/);
    const clean = html({ item: item(), review: true });
    assert.doesNotMatch(clean, /data-state="review"|▲/);
  } finally { await server.close(); }
});
