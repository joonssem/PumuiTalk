// 합성 입력이며 2026-12-09 실제 복사본의 줄 구조를 따른다. 실제 복사본은 Git 제외 원본으로 별도 검증한다.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { applyPriceBasis, DEFAULT_PRICE_BASIS } from '../../src/domain/purchase/price-basis.ts';
import { analyzeCart } from '../../src/parsers/index.ts';
import { inspectClipboard } from '../../src/clipboard/inspect.ts';
import { extractProductLinks } from '../../src/clipboard/product-links.ts';
import { createManualItem } from '../../src/pages/purchase-request/model.ts';
import { createPurchaseDraftStore } from '../../src/storage/purchase-draft.ts';
import { buildPurchaseMessage, parsePurchaseMessage } from '../../src/messenger/index.ts';
import { buildItemTables } from '../../src/export/item-table.ts';
import { evaluateExportSelection } from '../../src/domain/approval/review.ts';
import { buildApprovalExportWorkbook } from '../../src/export/approval-data.ts';

const context = { importBatchId: 'synthetic-coupang', importedAt: '2026-11-30T00:00:00Z' };
const analyze = (raw, shop) => analyzeCart(raw, context, shop);

const row = (name, { option = '옵션: 파랑, 2개', price = ['5,000원', '20%', '4,000', '원'], quantity = '1', notes = ['한달구매 1천+'], extra = [] } = {}) =>
  [name, option, '삭제', ...notes, '내일(목) 도착', ...price, '(1개당 2,000원)', ...extra, quantity].filter(Boolean).join('\n');
const rocket = (...rows) => ['로켓배송 상품', '무료배송 · 19,800원 이상 주문 가능', ...rows, '로켓배송 상품 추가하기'].join('\n');
const subtotal = (goods, fee, order) => `상품가격${goods}원+배송비${fee}\n=주문금액${order}원\n같은 판매자 상품 추가하기`;
const price = (amount) => ({ price: [amount, '원'] });

test('로켓배송 품목의 이름·옵션·현재가·장바구니 수량을 읽고 옵션의 포장 수량은 쓰지 않는다', () => {
  const result = analyze(rocket(row('합성 간식 21p'), row('합성 테이프', { ...price('17,770'), option: '', notes: ['4.5', '만족했어요 800+'] })));
  assert.equal(result.detection.status, 'detected');
  assert.equal(result.shop, 'coupang');
  const [a, b] = result.parsed.items;
  assert.deepEqual([a.productName, a.option, a.quantity, a.calculatedAmount, a.displayedOriginalAmount], ['합성 간식 21p', '파랑, 2개', 1, 4000, null]);
  assert.deepEqual([b.productName, b.option, b.quantity, b.calculatedAmount, b.displayedOriginalAmount], ['합성 테이프', null, 1, 17770, null]);
  for (const item of [a, b]) {
    assert.deepEqual([item.displayedShippingFee, item.shippingType, item.shippingFeeConfirmed, item.priceVerified], [0, 'free', false, false]);
  }
  assert.ok(result.parsed.warnings.some(w => w.code === 'selection'));
  assert.ok(!result.parsed.warnings.some(w => /19,800원/.test(w.message)));
});

test('로켓배송 합계가 최소 주문 금액보다 적으면 알린다', () => {
  assert.ok(analyze(rocket(row('합성 간식'))).parsed.warnings.some(w => /19,800원/.test(w.message)));
});

test('판매자배송은 업체 소계마다 나누어 금액과 배송비를 대조한다', () => {
  const parsed = analyze([rocket(row('합성 로켓', price('20,000'))), '판매자배송 상품',
    row('합성 A', price('3,000')), row('합성 B', price('4,000')), subtotal('7,000', '3,000원', '10,000'),
    row('합성 C', price('9,000')), subtotal('9,000', '무료', '9,000')].join('\n')).parsed;
  const [, a, b, c] = parsed.items;
  assert.equal(parsed.items.length, 4);
  assert.equal(parsed.shippingGroups.length, 1);
  assert.deepEqual(parsed.shippingGroups[0].itemIds, [a.id, b.id]);
  assert.equal(parsed.shippingGroups[0].displayedFee, 3000);
  assert.equal(parsed.shippingGroups[0].confirmedFee, null);
  assert.deepEqual([c.displayedShippingFee, c.shippingType], [0, 'free']);
  assert.ok([a, b, c].every(item => item.priceVerified));
  assert.ok(!parsed.warnings.some(w => w.code === 'subtotal'));
});

test('수량 2개 이상은 소계로 판정하고 소계가 없으면 금액을 추정하지 않는다', () => {
  const two = { ...price('4,000'), quantity: '2' };
  const unknown = analyze(rocket(row('합성 간식', two))).parsed.items[0];
  assert.deepEqual([unknown.quantity, unknown.calculatedAmount, unknown.displayedPayableAmount], [2, null, 4000]);
  assert.ok(unknown.warnings.some(w => w.code === 'price'));
  const seller = goods => analyze(['판매자배송 상품', row('합성 간식', two), subtotal(goods, '무료', goods)].join('\n'), 'coupang').parsed.items[0];
  assert.equal(seller('4,000').calculatedAmount, 4000);
  assert.equal(seller('8,000').calculatedAmount, 8000);
});

test('품절임박은 살 수 있는 상품이고 품절은 선택을 해제한다', () => {
  const [low, out] = analyze(rocket(row('합성 샤프', { notes: ['품절임박 ∙ 4개 남음'] }), row('합성 풀', { notes: ['품절'] }))).parsed.items;
  assert.equal(low.selected, true);
  assert.equal(out.selected, false);
});

test('쿠폰 상품은 쿠폰 할인액을 더한 적용 전 금액을 기본으로 쓰고 정상가는 쓰지 않는다', () => {
  const [item] = analyze(rocket(row('합성 사탕', { price: ['쿠폰할인', '24,000원', '41%', '14,010', '원'], extra: ['coupon', '2,490원 쿠폰할인 적용됨'] }))).parsed.items;
  assert.deepEqual([item.quantity, item.calculatedAmount, item.displayedOriginalAmount], [1, 14010, 16500]);
  const [before] = applyPriceBasis([item], DEFAULT_PRICE_BASIS).items;
  assert.deepEqual([before.calculatedAmount, before.discountedUnitPrice, before.priceVerified], [16500, 16500, false]);
  assert.equal(applyPriceBasis([before], 'after-coupon').items[0].calculatedAmount, 14010);
  const [plain] = analyze(rocket(row('합성 간식'))).parsed.items;
  assert.equal(applyPriceBasis([plain], DEFAULT_PRICE_BASIS).items[0].calculatedAmount, 4000);
  assert.ok(item.warnings.some(w => /2,490원 쿠폰/.test(w.message)));
});

test('잘린 복사본은 금액·수량·배송비를 만들지 않는다', () => {
  const [item] = analyze('합성 상품\n옵션: 파랑\n삭제', 'coupang').parsed.items;
  assert.deepEqual([item.quantity, item.calculatedAmount, item.displayedShippingFee, item.shippingType], [null, null, null, 'unknown']);
  assert.ok(item.warnings.some(w => w.code === 'shipping'));
  const empty = analyze('쿠팡 장바구니\n합성 상품');
  assert.equal(empty.shop, 'coupang');
  assert.deepEqual(empty.parsed.items, []);
});

test('판매자배송만 복사해도 쿠팡으로 판별한다', () => {
  assert.equal(analyze(['판매자배송 상품', row('합성 간식', price('4,000')), subtotal('4,000', '무료', '4,000')].join('\n')).shop, 'coupang');
});

test('쿠팡 Git 제외 복사본의 행별 수량·금액·배송과 메시지 왕복', async t => {
  let raw, expected;
  try {
    raw = await readFile(new URL('../fixtures/private/coupang-001.txt', import.meta.url), 'utf8');
    expected = JSON.parse(await readFile(new URL('../fixtures/private/coupang-expected.json', import.meta.url), 'utf8'));
  }
  catch (error) { if (error.code !== 'ENOENT') throw error; t.skip('실제 복사본 미제공'); return; }
  const result = analyze(raw);
  assert.equal(result.shop, 'coupang');
  const { items, shippingGroups } = result.parsed;
  // 실패해도 원문을 출력하지 않는다.
  assert.ok(JSON.stringify(items.map(item => item.calculatedAmount)) === JSON.stringify(expected.amounts), '행별 금액이 다름');
  assert.ok(items.every(item => item.quantity === 1 && item.option && item.selected && item.displayedShippingFee === 0 && !item.shippingFeeConfirmed));
  assert.ok(items.every((item, index) => item.priceVerified === index >= expected.verifiedFrom), '소계 대조 범위가 다름');
  const built = buildPurchaseMessage({ purpose: '로컬 확인', requestId: 'TEST-PRIVATE-CHECK', items, shippingGroups });
  assert.equal(built.ok, true);
  const received = parsePurchaseMessage(built.text);
  assert.equal(received.status, 'parsed');
  assert.ok(JSON.stringify(received.message) === JSON.stringify(built.message), '메시지 왕복 불일치');
});

test('쿠팡과 지원 쇼핑몰의 독립된 장바구니 근거는 혼합으로 차단한다', () => {
  const result = analyze('쿠팡 장바구니\nhttps://cart.coupang.com/cartView.pang\n'
    + 'https://item.gmarket.co.kr/Item?goodscode=1\n옵션선택 정보 A\n상품수량 1개');
  assert.equal(result.detection.status, 'mixed');
  assert.equal(result.parsed, null);
});

test('위장 호스트나 배송 문구만으로 쿠팡이라고 판별하지 않는다', () => {
  for (const raw of ['https://coupang.com.evil.test/cart', 'https://notcoupang.com/cart', '로켓배송\n무료배송\n9,900원']) {
    assert.notEqual(analyze(raw).detection.shop, 'coupang');
    assert.equal(analyze(raw).parsed, null);
  }
});

test('쿠팡 HTML은 링크 개수만 진단하고 미검증 상품 주소를 자동 추출하지 않는다', () => {
  const html = '<a href="https://www.coupang.com/vp/products/123?itemId=456&amp;vendorItemId=789&amp;tracking=private">합성</a>'
    + '<a href="https://coupang.com.evil.test/vp/products/123">위장</a>';
  const result = inspectClipboard('', html);
  assert.deepEqual(result.shops.coupang, { links: 1, products: 0 });
  assert.doesNotMatch(JSON.stringify(result), /private|tracking|vendorItemId|합성/);
  assert.deepEqual(extractProductLinks(html, 'coupang'), { status: 'extracted', urls: [] });
});

test('준비된 쿠팡 공통 스키마는 초안·메시지·출력에서 쇼핑몰과 확인 전 상태를 보존한다', () => {
  const item = { ...createManualItem('coupang', '합성 준비 품목'), id: 'synthetic-item',
    discountedUnitPrice: 1000, calculatedAmount: 1000, displayedPayableAmount: 1000,
    productUrl: 'https://www.coupang.com/vp/products/123', priceSource: 'user',
  };
  const data = new Map();
  const store = createPurchaseDraftStore({ getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) });
  const draft = { items: [item], purpose: '합성 준비', recentBudgets: [], favoriteBudgets: [], requestNumber: 'TEST-COUPANG' };
  assert.equal(store.save(draft).status, 'saved');
  const saved = store.load();
  assert.equal(saved.status, 'loaded');
  assert.deepEqual(saved.draft.items, [item]);
  const built = buildPurchaseMessage({ purpose: draft.purpose, requestId: draft.requestNumber, items: saved.draft.items, shippingGroups: [] });
  assert.equal(built.ok, true);
  assert.match(built.text, /쿠팡/);
  const parsed = parsePurchaseMessage(built.text);
  assert.equal(parsed.status, 'parsed');
  const receivedItem = parsed.message.budgets[0].items[0];
  assert.equal(receivedItem.shop, 'coupang');
  assert.deepEqual(receivedItem.amount, { value: 1000, status: 'unconfirmed' });
  assert.equal(parsed.message.totals.shippingConfirmed, 0);
  assert.equal(buildItemTables(parsed.message)[0].ready, false);
  const versions = [{ versionId: 'v', requestId: draft.requestNumber, status: 'new', message: parsed.message, receivedAt: null }];
  const review = evaluateExportSelection(versions, [{ versionId: 'v', itemNumbers: [1] }], []);
  const output = buildApprovalExportWorkbook(review, versions);
  assert.equal(output.ok, true);
  assert.ok(output.workbook.sheets[0].rows[1].includes('쿠팡'));
});
