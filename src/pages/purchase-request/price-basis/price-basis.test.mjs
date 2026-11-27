// 예상단가 기준(쿠폰 적용 전·후) 화면 상태를 확인한다. 품목·업체·금액은 모두 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { splitItemByBudget } from '../../../domain/budget/index.ts';
import { createPurchaseDraftStore, startNewRequestDraft } from '../../../storage/purchase-draft.ts';
import { createManualItem } from '../model.ts';
import { draftFingerprint } from '../unsaved.ts';
import { clearSplitWithBasis, initialPriceBasis, priceBasisNotice, switchPriceBasis } from './price-basis-state.ts';

const coupon = (id, over = {}) => ({
  ...createManualItem('gmarket', `합성 ${id}`), id, quantity: 2, discountedUnitPrice: 900, calculatedAmount: 1800,
  displayedOriginalAmount: 2000, displayedPayableAmount: 1800, priceSource: 'line-total', userVerified: true, ...over,
});
const plain = (id) => ({ ...createManualItem('yes24', `합성 ${id}`), id, quantity: 1, discountedUnitPrice: 500, calculatedAmount: 500 });
const base = { items: [], purpose: '', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-synthetic' };

test('처음은 적용 전, 기준이 없는 옛 초안에 품목이 있으면 적용 후로 연다', () => {
  assert.equal(initialPriceBasis(null), 'before-coupon');
  assert.equal(initialPriceBasis(base), 'before-coupon');
  assert.equal(initialPriceBasis({ ...base, items: [coupon('a')] }), 'after-coupon');
  assert.equal(initialPriceBasis({ ...base, items: [coupon('a')], priceBasis: 'before-coupon' }), 'before-coupon');
  assert.equal(initialPriceBasis({ ...base, priceBasis: 'after-coupon' }), 'after-coupon');
});

test('기준을 바꾸면 담기 전 품목과 구매 목록에 모두 적용하고 두 목록의 건수를 합친다', () => {
  // i2만 적용 전 금액이 업체 소계와 대조된 근거가 있다. i3은 근거가 있어도 적용 전은 대조되지 않았다.
  const result = switchPriceBasis(
    [coupon('d1'), coupon('d2', { priceSource: 'user' }), plain('d3')],
    [
      coupon('i1'),
      coupon('i2', { priceVerified: true, amountVerification: { beforeCoupon: true, afterCoupon: true } }),
      coupon('i3', { priceVerified: true, amountVerification: { beforeCoupon: false, afterCoupon: true } }),
    ],
    'before-coupon',
  );
  assert.deepEqual(result.drafts.map(item => item.calculatedAmount), [2000, 1800, 500]);
  assert.deepEqual(result.items.map(item => item.calculatedAmount), [2000, 2000, 2000]);
  assert.deepEqual(result.items.map(item => item.priceVerified), [false, true, false]);
  // 바뀐 4개 중 d1, i1, i3이 확인 전이다.
  assert.deepEqual([result.changed, result.skipped, result.unconfirmed], [4, 1, 3]);
});

test('바뀐 건수, 바꾸지 않은 건수와 해제되는 확인을 알린다', () => {
  const text = priceBasisNotice('before-coupon', { changed: 3, skipped: 1, unconfirmed: 2 });
  assert.match(text, /쿠폰 적용 전/);
  assert.match(text, /3개 품목의 금액을 바꿨어요/);
  assert.match(text, /직접 확인 표시는 해제/);
  assert.match(text, /그중 2개는 '확인 전'이니 금액을 확인해 주세요/);
  assert.match(text, /무료 조건 배송비는 다시 확인/);
  assert.match(text, /직접 고쳤거나 예산을 나눈 1개 품목은 바꾸지 않았어요/);
  const matched = priceBasisNotice('before-coupon', { changed: 2, skipped: 0, unconfirmed: 0 });
  assert.match(matched, /바뀐 금액은 모두 장바구니 소계와 맞아 확인 상태예요/);
  assert.doesNotMatch(matched, /확인 전'/);
  const none = priceBasisNotice('after-coupon', { changed: 0, skipped: 0, unconfirmed: 0 });
  assert.match(none, /쿠폰 적용 후/);
  assert.match(none, /금액이 바뀐 품목은 없어요/);
  assert.doesNotMatch(none, /해제|바꾸지 않았|소계/);
});

test('가격 기준만 바꿔도 저장하지 않은 변경이고, 새 요청은 기준을 유지한다', () => {
  assert.notEqual(draftFingerprint({ ...base, priceBasis: 'before-coupon' }), draftFingerprint({ ...base, priceBasis: 'after-coupon' }));
  assert.equal(startNewRequestDraft({ ...base, priceBasis: 'after-coupon' }, 'PT-next').priceBasis, 'after-coupon');
});

test('분할한 뒤 기준을 바꾸고 해제하면 원본은 현재 기준 금액으로 돌아온다', () => {
  const parent = coupon('s', { budgetId: 'a', budgetName: '가' });
  const split = splitItemByBudget([parent, coupon('o')], 's', [
    { budget: { id: 'a', name: '가' }, quantity: 1 }, { budget: { id: 'b', name: '나' }, quantity: 1 },
  ]);
  assert.equal(split.ok, true);
  const switched = switchPriceBasis([], split.items, 'before-coupon');
  // 분할한 원본은 전환할 때 건너뛴다.
  assert.equal(switched.items.find(item => item.id === 's').calculatedAmount, 1800);
  const cleared = clearSplitWithBasis(switched.items, 's', 'before-coupon');
  assert.equal(cleared.ok, true);
  assert.deepEqual(cleared.items.map(item => [item.id, item.calculatedAmount, item.discountedUnitPrice]), [['s', 2000, 1000], ['o', 2000, 1000]]);
  assert.equal(cleared.items[0].userVerified, false);
  assert.match(cleared.notice, /수량 분할을 해제했습니다/);
  assert.match(cleared.notice, /쿠폰 적용 전 기준으로 맞췄어요/);
  assert.match(cleared.notice, /'확인 전'/);
});

test('기준이 그대로이면 분할 해제는 금액과 확인을 바꾸지 않는다', () => {
  const split = splitItemByBudget([coupon('s', { budgetId: 'a', budgetName: '가' })], 's', [
    { budget: { id: 'a', name: '가' }, quantity: 1 }, { budget: { id: 'b', name: '나' }, quantity: 1 },
  ]);
  const cleared = clearSplitWithBasis(split.items, 's', 'after-coupon');
  assert.deepEqual([cleared.items.length, cleared.items[0].calculatedAmount, cleared.items[0].userVerified], [1, 1800, true]);
  assert.equal(cleared.notice, '수량 분할을 해제했습니다.');
  assert.equal(clearSplitWithBasis(cleared.items, 's', 'after-coupon').ok, false);
});

async function withPage(draft, run) {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(createPurchaseDraftStore(storage).save(draft).status, 'saved');
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  globalThis.window = { localStorage: storage };
  try {
    const { PurchaseRequest } = await server.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx');
    const { ItemCard } = await server.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx');
    const card = item => renderToStaticMarkup(React.createElement(ItemCard, { item, review: true, onChange() {}, onRemove() {} }));
    run(renderToStaticMarkup(React.createElement(PurchaseRequest)), card);
  } finally {
    delete globalThis.window;
    await server.close();
  }
}
const checked = (html) => [...html.matchAll(/<input[^>]*data-price-basis="([^"]+)"[^>]*>/g)]
  .map(match => [match[1], match[0].includes('checked=""')]);

test('두 금액이 있는 품목이 있으면 선택을 한 번만 보이고, 옛 초안은 적용 후가 선택돼 있다', async () => {
  await withPage({ ...base, items: [coupon('a')] }, html => {
    assert.deepEqual(checked(html), [['before-coupon', false], ['after-coupon', true]]);
    assert.match(html, /예상단가 기준/);
  });
  await withPage({ ...base, items: [coupon('a')], priceBasis: 'before-coupon' }, html => {
    assert.deepEqual(checked(html), [['before-coupon', true], ['after-coupon', false]]);
  });
});

test('두 금액이 있는 품목이 없으면 선택을 보이지 않는다', async () => {
  await withPage({ ...base, items: [plain('a')] }, html => {
    assert.deepEqual(checked(html), []);
    assert.doesNotMatch(html, /예상단가 기준/);
  });
});

test('펼친 카드는 쿠폰 두 금액을 보이고, 두 금액이 없는 품목은 표시 금액을 보인다', async () => {
  await withPage(base, (_, card) => {
    assert.match(card(coupon('a')), /쿠폰 적용 전 2,000원 · 적용 후 1,800원/);
    assert.match(card({ ...coupon('b'), shop: 'yes24' }), /표시 금액 1,800원/);
  });
});
