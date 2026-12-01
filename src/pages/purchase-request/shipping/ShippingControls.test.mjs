// 모든 품목·업체·예산은 합성 자료다. 배송비 확인 카드의 문구와 선택 규칙을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { confirmShippingFee, createManualShippingGroup, deferShipping, setFreeShippingConfirmed } from '../../../domain/shipping/index.ts';
import { createManualItem } from '../model.ts';
import { budgetCandidates, validateConfirmation } from './shipping-validation.ts';
import { buildShippingCards } from './shipping-cards.ts';

const group = { id: 'ship', shop: 'yes24', seller: '합성 판매처', itemIds: ['parent'], displayedFee: 3000,
  expectedFee: null, confirmedFee: null, confirmedAt: null, freeShippingThreshold: null, budgetId: null };
const parent = { ...createManualItem('yes24', '합성 도서'), id: 'parent', seller: '합성 판매처', calculatedAmount: 12000, budgetId: 'old', shippingGroupId: 'ship' };
const splitItems = [parent,
  { ...parent, id: 'a', parentItemId: parent.id, budgetId: 'a', budgetName: '합성 예산 A', calculatedAmount: 6000 },
  { ...parent, id: 'b', parentItemId: parent.id, budgetId: 'b', budgetName: '합성 예산 B', calculatedAmount: 6000 },
];
const AT = '2026-11-25T09:00:00.000Z';
const DEFER = />잘 모르겠어요\. 담당자에게 맡길게요<\/button>/;
// 버튼은 품목 구분용 aria-label을 갖고, 보이는 글자를 그대로 담는다.
const button = text => new RegExp(`<button[^>]*aria-label="[^"]*${text}"[^>]*>${text}</button>`);

test('분할 원본을 제외하고 여러 예산 중 하나를 명시적으로 선택해야 유료 배송비를 확정할 수 있다', () => {
  const candidates = budgetCandidates(group, splitItems);
  assert.deepEqual(candidates.map(budget => budget.id), ['a', 'b']);
  assert.equal(validateConfirmation('3000', '', candidates).ok, false);
  assert.equal(validateConfirmation('3000', 'old', candidates).ok, false);
  assert.deepEqual(validateConfirmation('3000', 'a', candidates), { ok: true, fee: 3000, budgetId: 'a' });
  assert.deepEqual(validateConfirmation('0', '', candidates), { ok: true, fee: 0, budgetId: null });
  assert.equal(validateConfirmation('3000', '', candidates.slice(0, 1), true).ok, false);
  for (const invalid of ['', '-1', '1.5', '9007199254740992']) {
    assert.equal(validateConfirmation(invalid, 'a', candidates).ok, false);
  }
});

async function render() {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  const { ShippingControls } = await server.ssrLoadModule('/src/pages/purchase-request/shipping/ShippingControls.tsx');
  const refuse = () => { throw new Error('사용자 조작 없이 호출함'); };
  const html = (items, groups = [], confirmations = [], deferrals = []) => renderToStaticMarkup(React.createElement(ShippingControls, {
    cards: buildShippingCards(items, groups, confirmations, deferrals),
    onConfirm: refuse, onClear: refuse, onDefer: refuse, onResume: refuse, onFree: refuse, onCreate: refuse, onRemove: refuse,
  }));
  return { server, html };
}
const one = { ...parent, budgetId: 'a', budgetName: '합성 예산 A' };

test('무료 조건 없이 모두 담은 묶음은 제안값 확인 버튼 하나와 달라요를 보인다', async () => {
  const { server, html } = await render();
  try {
    const markup = html([one], [group]);
    assert.match(markup, /장바구니 표시값<\/dt><dd>3,000원/);
    assert.match(markup, /무료 조건<\/dt><dd>표시 없음/);
    assert.match(markup, /가져온 묶음 1개 중 1개 · 내 품목 합계 12,000원/);
    assert.match(markup, button('3,000원이 맞아요'));
    assert.match(markup, button('달라요'));
    assert.match(markup, DEFER);
    assert.doesNotMatch(markup, /type="radio"|자동 입력/);
    assert.match(markup, /data-need-focus="shipping"/);
    assert.match(html([one], [{ ...group, displayedFee: 0 }]), button('무료배송이 맞아요'));
  } finally { await server.close(); }
});

test('그 밖의 사유는 표시값·무료·직접 입력을 기본 선택 없이 보인다', async () => {
  const { server, html } = await render();
  try {
    const partial = html([one], [{ ...group, itemIds: ['parent', 'other'] }]);
    assert.match(partial, /장바구니 일부만 담았어요\. 표시된 배송비와 다를 수 있어요\./);
    assert.match(partial, /가져온 묶음 2개 중 1개/);
    assert.equal(partial.match(/type="radio"/g).length, 3);
    assert.match(partial, /장바구니 표시값 3,000원/);
    assert.match(partial, /무료 \(0원\)/);
    assert.match(partial, /직접 입력/);
    assert.doesNotMatch(partial, /checked=""|이 맞아요/);
    assert.match(partial, DEFER);

    const noValue = html([one], [{ ...group, displayedFee: null }]);
    assert.equal(noValue.match(/type="radio"/g).length, 2);
    assert.doesNotMatch(noValue, /장바구니 표시값 [\d,]+원/);

    const budgets = html(splitItems, [group]);
    assert.match(budgets, /부담 예산 선택/);
    assert.match(budgets, /합성 예산 B/);
    assert.match(budgets, /여러 예산에 걸친 배송비/);
    assert.match(budgets, /유료 배송비를 선택하면 부담 예산을 함께 지정해야 합니다/);
    assert.doesNotMatch(partial, /유료 배송비를 선택하면 부담 예산을 함께 지정해야 합니다/);
  } finally { await server.close(); }
});

test('확인·맡김·변경 후 상태를 안내 문구로 구분한다', async () => {
  const { server, html } = await render();
  try {
    const confirmations = confirmShippingFee([group], [one], [], { groupId: 'ship', fee: 3000, confirmedAt: AT }).confirmations;
    const done = html([one], [group], confirmations);
    assert.match(done, /✓ 직접 확인함 · 3,000원/);
    assert.match(done, button('다시 확인하기'));
    assert.doesNotMatch(done, DEFER);
    assert.doesNotMatch(done, /data-need-focus/);

    const changed = html([{ ...one, quantity: 2 }], [group], confirmations);
    assert.match(changed, /예산이나 담은 품목이 바뀌었어요\. 배송비를 다시 확인해 주세요\./);
    assert.match(changed, /예산을 먼저 정한 뒤 배송비를 확인해 주세요\./);

    const deferred = html([one], [group], [], deferShipping([group], [one], [], [], 'ship').deferrals);
    assert.match(deferred, /담당자 확인 요청 · 메시지에 &#x27;확인 전&#x27;으로 표시돼요\./);
    assert.match(deferred, button('직접 확인할게요'));
    assert.match(deferred, /data-shipping-state="deferred"/);
    // 메시지에 실을 표시값이 없으면 '미확인'으로 나간다.
    const empty = { ...group, displayedFee: null };
    assert.match(html([one], [empty], [], deferShipping([empty], [one], [], [], 'ship').deferrals), /메시지에 &#x27;미확인&#x27;으로 표시돼요/);
  } finally { await server.close(); }
});

test('그룹 없는 무료배송과 배송 정보 없는 품목, 직접 입력 그룹', async () => {
  const { server, html } = await render();
  try {
    const freeItem = id => ({ ...one, id, productName: `합성 무료 ${id}`, shippingGroupId: null, shippingType: 'free', displayedShippingFee: 0 });
    const items = [freeItem('x'), freeItem('y')];
    const pending = html(items);
    assert.match(pending, /품목 2개/);
    assert.match(pending, button('무료배송이 맞아요'));
    assert.match(pending, button('달라요'));
    assert.match(pending, DEFER);
    const done = html(setFreeShippingConfirmed(items, ['x', 'y'], true).items);
    assert.match(done, /✓ 직접 확인함 · 0원/);
    assert.match(done, button('확인 해제'));

    const bare = id => ({ ...one, id, shippingGroupId: null, shippingType: 'unknown' });
    const none = html([bare('m'), bare('n')]);
    assert.match(none, /배송 정보가 없어요/);
    assert.match(none, button('배송비 직접 입력'));
    assert.match(none, button('같은 업체 2개 묶어 입력'));
    assert.match(none, DEFER);

    const manual = createManualShippingGroup([], [bare('m')], { key: 'k', itemIds: ['m'] });
    const manualHtml = html(manual.items, manual.groups);
    assert.match(manualHtml, button('직접 입력 배송 그룹 해제'));
    assert.equal(manualHtml.match(/type="radio"/g).length, 2);
    // 전체를 한 번에 확인하는 버튼은 없다.
    assert.doesNotMatch(pending + none, />(전체|모두)[^<]*확인[^<]*<\/button>/);
  } finally { await server.close(); }
});

test('배송비 직접 입력 칸은 조합 중이 아닌 Enter 키로 확인을 실행할 수 있다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ChoiceForm } = await server.ssrLoadModule('/src/pages/purchase-request/shipping/ShippingControls.tsx');
    assert.equal(typeof ChoiceForm, 'function', 'ChoiceForm이 export되어야 한다');
    const card = buildShippingCards([one], [{ ...group, displayedFee: null }], [], [])[0];
    let element;
    const Harness = () => {
      element = ChoiceForm({ card, label: '배송비 1', value: null, offerFree: true, onConfirm: () => ({ ok: true }) });
      return element;
    };
    renderToStaticMarkup(React.createElement(Harness));
    const findInput = node => {
      if (Array.isArray(node)) return node.map(findInput).find(Boolean);
      if (!React.isValidElement(node)) return undefined;
      if (node.type === 'input' && node.props.inputMode === 'numeric') return node;
      return findInput(node.props.children);
    };
    const customInput = findInput(element);
    assert.ok(customInput, '직접 입력 칸이 있어야 한다');
    assert.equal(typeof customInput.props.onKeyDown, 'function', '직접 입력 칸에 Enter 제출 핸들러가 있어야 한다');
  } finally { await server.close(); }
});
