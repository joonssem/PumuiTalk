// 전부 합성 입력이다. 쿠팡 실제 장바구니 형식이나 현재 서비스 이용 가능 여부를 가정하지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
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

test('쿠팡 입력은 준비 중으로 식별하고 상품·금액·배송비를 생성하지 않는다', () => {
  for (const raw of ['https://cart.coupang.com/cartView.pang\n합성 상품\n9,900원\n무료배송', '쿠팡 장바구니\n로켓배송\n와우회원 0원']) {
    const result = analyze(raw);
    assert.equal(result.detection.status, 'preparing');
    assert.equal(result.detection.shop, 'coupang');
    assert.equal(result.shop, null);
    assert.equal(result.parsed, null);
  }
});

test('다른 쇼핑몰 수동 선택이나 쿠팡 직접 지정으로 준비 차단을 우회하지 않는다', () => {
  assert.equal(analyze('쿠팡 장바구니\n합성 상품', 'gmarket').parsed, null);
  const result = analyze('합성 상품\n상품금액 1,000원', 'coupang');
  assert.equal(result.detection.status, 'preparing');
  assert.equal(result.parsed, null);
});

test('쿠팡과 지원 쇼핑몰의 독립된 장바구니 근거는 혼합으로 차단한다', () => {
  const result = analyze('쿠팡 장바구니\nhttps://cart.coupang.com/cartView.pang\n'
    + 'https://item.gmarket.co.kr/Item?goodscode=1\n옵션선택 정보 A\n상품수량 1개');
  assert.equal(result.detection.status, 'mixed');
  assert.equal(result.parsed, null);
});

test('위장 호스트나 배송 문구만으로 쿠팡이라고 판별하지 않는다', () => {
  for (const raw of ['https://coupang.com.evil.test/cart', 'https://notcoupang.com/cart', '로켓배송\n무료배송\n9,900원']) {
    assert.notEqual(analyze(raw).detection.status, 'preparing');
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
