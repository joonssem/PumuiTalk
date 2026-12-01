// 모든 입력은 합성 자료다. 품목별 '금액 확인' 체크의 상태와 변경 값을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createManualItem, editItem } from '../model.ts';

const find = (node, match) => {
  if (Array.isArray(node)) return node.map(child => find(child, match)).find(Boolean);
  if (!React.isValidElement(node)) return undefined;
  return match(node) ? node : find(node.props.children, match);
};
const priced = (over = {}) => ({ ...editItem(createManualItem('yes24', '합성 도서'), { discountedUnitPrice: 1000 }), ...over });
const server = () => createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false }, appType: 'custom' });

test('금액 확인 체크는 상품명을 포함한 이름을 갖고 확인 가능 여부를 글자로 알린다', async () => {
  const vite = await server();
  try {
    const { AmountCheck } = await vite.ssrLoadModule('/src/pages/purchase-request/status/AmountCheck.tsx');
    const html = item => renderToStaticMarkup(React.createElement(AmountCheck, { item, onChange() {} }));
    const input = markup => markup.match(/<input[^>]*>/)[0];

    const open = html(priced());
    assert.match(input(open), /type="checkbox"/);
    assert.match(input(open), /aria-label="합성 도서 금액 확인"/);
    assert.doesNotMatch(input(open), /disabled|checked=/);
    assert.match(open, /상품금액 1,000원/);
    assert.match(input(open), /data-need-focus="amount"/);
    assert.match(open, /data-todo="true"/);
    assert.match(open, /▲ 확인 전/);
    assert.doesNotMatch(input(html(priced({ selected: false }))), /data-need-focus/);

    const checked = html(priced({ userVerified: true }));
    assert.match(input(checked), /checked/);
    assert.doesNotMatch(input(checked), /disabled|data-need-focus/);
    assert.doesNotMatch(checked, /data-todo|▲/);

    const empty = html(createManualItem('yes24', '합성 금액 없음'));
    assert.match(input(empty), /disabled/);
    assert.doesNotMatch(input(empty), /checked/);
    assert.match(empty, /상품금액이 필요합니다/);

    const subtotal = html(priced({ priceVerified: true }));
    assert.match(input(subtotal), /disabled/);
    assert.match(input(subtotal), /checked/);
    assert.match(subtotal, /소계 대조/);

    const unnamed = html(priced({ productName: '' }));
    assert.match(input(unnamed), /aria-label="상품명 없는 품목 금액 확인"/);
  } finally { await vite.close(); }
});

test('체크를 바꾸면 사용자 확인만 바뀐 품목을 전달한다', async () => {
  const vite = await server();
  try {
    const { AmountCheck } = await vite.ssrLoadModule('/src/pages/purchase-request/status/AmountCheck.tsx');
    for (const [item, value] of [[priced(), true], [priced({ userVerified: true }), false], [priced({ id: 'p#budget-1', parentItemId: 'p' }), true]]) {
      let element;
      const changes = [];
      const Harness = () => { element = AmountCheck({ item, onChange: next => changes.push(next) }); return element; };
      renderToStaticMarkup(React.createElement(Harness));
      find(element, node => node.type === 'input').props.onChange({ target: { checked: value } });
      assert.deepEqual(changes, [{ ...item, userVerified: value }]);
    }
  } finally { await vite.close(); }
});

test('구매 화면의 품목 카드에 금액 확인과 새 요청 버튼이 있고 분할 행에도 체크가 있다', async () => {
  const vite = await server();
  try {
    const { ItemCard, PurchaseRequest } = await vite.ssrLoadModule('/src/pages/purchase-request/PurchaseRequest.tsx');
    const split = priced({ id: 'p#budget-1', parentItemId: 'p' });
    const card = renderToStaticMarkup(React.createElement(ItemCard, { item: split, onChange() {}, onRemove() {} }));
    assert.match(card, /aria-label="합성 도서 금액 확인"/);
    const page = renderToStaticMarkup(React.createElement(PurchaseRequest));
    assert.match(page, />새 요청<\/button>/);
    assert.match(page, /다시 보낼 때는 누르지 않습니다/);
  } finally { await vite.close(); }
});
