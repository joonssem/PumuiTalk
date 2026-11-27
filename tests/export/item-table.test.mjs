// 모든 입력은 합성이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildItemTables, cleanSpec, itemTableToTsv } from '../../src/export/item-table.ts';

const known = (value) => ({ value, status: 'confirmed' });
const pending = (value) => ({ value, status: 'unconfirmed' });
const unknown = { value: null, status: 'unknown' };
const item = (number, over = {}) => ({
  number, productName: `합성 상품 ${number}`, shop: 'gmarket', seller: '합성상사', option: null, productUrl: null,
  quantity: 1, unit: '개', unitPrice: known(1000), amount: known(1000), shipping: { kind: 'group', groupLabel: 'G1' }, ...over,
});
const group = (label, itemNumbers, fee, budgetId = null) => ({
  label, seller: '합성상사', fee, budgetId, budgetName: null, itemNumbers,
});

test('품의서 7개 칸으로 만들고 확인한 배송비를 한 행으로 합친다', () => {
  const [table] = buildItemTables({
    budgets: [{ budgetId: 'a', budgetName: '합성 예산', items: [
      item(1, { option: '색상핑크' }),
      item(2, { quantity: 2, unit: null, unitPrice: known(9900), amount: known(19800), shipping: { kind: 'group', groupLabel: 'G2' } }),
      item(3, { shipping: { kind: 'item', fee: known(0) } }),
    ] }],
    shippingGroups: [group('G1', [1], known(3000), 'a'), group('G2', [2], known(2500), 'a')],
  });
  assert.deepEqual(table.rows.map((r) => [r.no, r.content, r.spec, r.quantity, r.unit, r.unitPrice, r.amount]), [
    ['1-1', '합성 상품 1', '핑크', 1, '개', 1000, 1000],
    ['1-2', '합성 상품 2', null, 2, '개', 9900, 19800],
    ['1-3', '합성 상품 3', null, 1, '개', 1000, 1000],
    ['1-4', '배송비', null, 1, '건', 5500, 5500],
  ]);
  assert.equal(table.total, 27300);
  assert.equal(table.ready, true);
});

test('확인 전·미확인 값은 숨기거나 0으로 바꾸지 않고 문제로 표시한다', () => {
  const [table] = buildItemTables({
    budgets: [{ budgetId: null, budgetName: null, items: [
      item(1, { unitPrice: pending(1000), amount: pending(1000) }),
      item(2, { unitPrice: unknown, amount: unknown }),
      item(3, { quantity: 3, unitPrice: unknown, amount: known(1000), shipping: { kind: 'item', fee: unknown } }),
      item(4, { quantity: null }),
    ] }],
    shippingGroups: [group('G1', [1, 2, 4], pending(3000))],
  });
  assert.deepEqual(table.rows.map((r) => r.issues), [
    ['amount-unconfirmed'], ['amount-unknown'], ['unit-price-unknown'], ['quantity-unknown'],
  ]);
  assert.deepEqual([table.rows[1].amount, table.rows[2].unitPrice], [null, null]);
  assert.equal(table.total, 3000);
  assert.deepEqual(
    [table.unconfirmedCount, table.unknownCount, table.unconfirmedShippingCount, table.ready],
    [1, 1, 2, false],
  );
});

test('예산마다 표를 나누고 배송비는 부담 예산에 한 번만 넣는다', () => {
  const result = buildItemTables({
    budgets: [
      { budgetId: 'a', budgetName: '가', items: [item(1)] },
      { budgetId: 'b', budgetName: '나', items: [item(2)] },
    ],
    shippingGroups: [group('G1', [1, 2], known(3000), 'b')],
  });
  assert.deepEqual(result.map((t) => [t.budgetName, t.total, t.rows.map((r) => r.no)]), [
    ['가', 1000, ['1-1']], ['나', 4000, ['2-1', '2-2']],
  ]);
});

test('부담 예산이 없는 배송비는 품목이 한 표에만 있으면 그 표에 넣고, 아니면 따로 알린다', () => {
  const [only] = buildItemTables({
    budgets: [{ budgetId: null, budgetName: null, items: [item(1)] }],
    shippingGroups: [group('G1', [1], known(3000))],
  });
  assert.equal(only.total, 4000);
  const split = buildItemTables({
    budgets: [{ budgetId: 'a', budgetName: '가', items: [item(1)] }, { budgetId: 'b', budgetName: '나', items: [item(2)] }],
    shippingGroups: [group('G1', [1, 2], known(3000))],
  });
  assert.deepEqual(split.map((t) => [t.total, t.unconfirmedShippingCount, t.ready]), [[1000, 1, false], [1000, 1, false]]);
});

test('규격은 G마켓 옵션의 항목 이름만 떼고 다른 글은 바꾸지 않는다', () => {
  assert.equal(cleanSpec('gmarket', '색상핑크'), '핑크');
  assert.equal(cleanSpec('gmarket', '사이즈선택220x155 / 색상선택다크네이비'), '220x155 / 다크네이비');
  assert.equal(cleanSpec('gmarket', '상품선택GT 플러그 블랙'), 'GT 플러그 블랙');
  assert.equal(cleanSpec('gmarket', '선택2H(12자루)'), '2H(12자루)');
  assert.equal(cleanSpec('gmarket', '색상: 검정'), '검정');
  assert.equal(cleanSpec('gmarket', '추가구성: 합성 테이프 1개'), '추가구성: 합성 테이프 1개');
  assert.equal(cleanSpec('gmarket', '색상'), '색상');
  assert.equal(cleanSpec('iscreammall', '색상핑크'), '색상핑크');
  assert.equal(cleanSpec('gmarket', null), null);
});

test('표 복사는 탭으로 나누고 수식처럼 보이는 글은 텍스트로 만든다', () => {
  const [table] = buildItemTables({
    budgets: [{ budgetId: null, budgetName: null, items: [item(1, { productName: '=합성\t상품', unitPrice: unknown })] }],
    shippingGroups: [group('G1', [1], known(0))],
  });
  assert.equal(itemTableToTsv(table), '순번\t내용\t규격\t수량\t단위\t예상단가\t예상금액\r\n1-1\t\'=합성 상품\t\t1\t개\t\t1000');
  assert.equal(itemTableToTsv(table, { header: false }).startsWith('1-1\t'), true);
});
