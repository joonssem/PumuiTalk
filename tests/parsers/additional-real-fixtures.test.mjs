import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { analyzeCart } from '../../src/parsers/index.ts';
import { buildPurchaseMessage, parsePurchaseMessage } from '../../src/messenger/index.ts';
import { buildItemTables } from '../../src/export/item-table.ts';

for (const shop of ['emart', 'kyobo']) {
  test(`${shop} Git 제외 복사본의 행별 수량·가격·배송·선택과 메시지 왕복`, async t => {
    let raw, expected;
    try {
      [raw, expected] = await Promise.all([
        readFile(new URL(`../fixtures/private/${shop}-001.txt`, import.meta.url), 'utf8'),
        readFile(new URL('../fixtures/private/additional-expected.json', import.meta.url), 'utf8'),
      ]);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      t.skip('실제 복사본 또는 로컬 기대값 미제공'); return;
    }
    const result = analyzeCart(raw, { importBatchId: `private-${shop}`, importedAt: '2026-11-27' });
    assert.equal(result.shop, shop);
    const rows = result.parsed.items.map(item => [item.quantity, item.discountedUnitPrice, item.displayedPayableAmount,
      item.calculatedAmount, item.displayedShippingFee, item.freeShippingThreshold, item.selected]);
    // 실패해도 실제 업무 값과 원문을 테스트 출력에 노출하지 않는다.
    const expectedRows = JSON.parse(expected)[shop].filter(row => row[6]);
    assert.ok(JSON.stringify(rows) === JSON.stringify(expectedRows), '로컬 원본의 품절 제외 후 행별 기대값과 다름');
    assert.ok(result.parsed.items.every(item => !item.shippingFeeConfirmed && !item.priceVerified));
    const selected = result.parsed.items.filter(item => item.selected);
    const built = buildPurchaseMessage({ purpose: '로컬 확인', requestId: 'TEST-PRIVATE-CHECK', items: selected, shippingGroups: result.parsed.shippingGroups });
    assert.equal(built.ok, true);
    const received = parsePurchaseMessage(built.text);
    assert.equal(received.status, 'parsed');
    assert.ok(JSON.stringify(received.message) === JSON.stringify(built.message), '메시지 왕복 불일치');
    const total = buildItemTables(received.message).reduce((sum, table) => sum + table.total, 0);
    assert.ok(total === selected.reduce((sum, item) => sum + (item.calculatedAmount ?? 0), 0), '확인 전 배송비가 표 합계에 들어감');
  });
}
