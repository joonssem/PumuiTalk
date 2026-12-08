// 모든 입력은 합성 데이터이다. 에듀파인 품목내역(업로드 양식 5열) 행과 기안문 본문을 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateExportSelection } from '../../src/domain/approval/review.ts';
import { buildPurchaseMessage } from '../../src/messenger/index.ts';
import { EDUFINE_ITEM_HEADER, buildEdufineItems } from '../../src/export/edufine-items.ts';
import { buildEdufineXls } from '../../src/export/edufine-xls.ts';
import { readXls } from './read-xls.mjs';
import { buildDraftText, koreanAmount, formalAmount, withObjectParticle } from '../../src/export/draft-text.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName: `합성 ${id}`, option: null,
    productUrl: null, quantity: 2, unit: '개', selected: true, originalUnitPrice: null,
    discountedUnitPrice: 500, displayedOriginalAmount: null, displayedPayableAmount: 1000, discountAmount: null,
    calculatedAmount: 1000, priceSource: 'line-total', priceVerified: true, shippingGroupId: 'g1', displayedShippingFee: 3000,
    shippingType: 'bundle', freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: 'b-a', budgetName: '학교운영비',
    purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [], userVerified: false,
    ...overrides,
  };
}
const CONFIRMED_GROUPS = [
  { id: 'g1', shop: 'gmarket', seller: '합성상사', itemIds: [], displayedFee: 3000, freeShippingThreshold: null, expectedFee: 3000, confirmedFee: 3000, confirmedAt: 'x', budgetId: 'b-a' },
  { id: 'g2', shop: 'yes24', seller: null, itemIds: [], displayedFee: 0, freeShippingThreshold: null, expectedFee: 0, confirmedFee: 0, confirmedAt: 'x', budgetId: null },
];
function version(versionId, requestId, items, { groups = CONFIRMED_GROUPS, purpose = '합성 수업 준비물 구입' } = {}) {
  const built = buildPurchaseMessage({ purpose, requestId, items, shippingGroups: groups });
  assert.equal(built.ok, true, JSON.stringify(built));
  return { versionId, requestId, status: 'new', message: built.message, receivedAt: '2026-12-01T00:30:00Z' };
}
const prepare = (versions, selections) => buildEdufineItems(evaluateExportSelection(versions, selections), versions);

test('에듀파인 품목내역 머리글은 업로드 양식의 5열 순서다', () => {
  assert.deepEqual(EDUFINE_ITEM_HEADER, ['내용', '규격', '단위', '수량', '예상단가']);
});

test('확인된 품목과 확정 배송비를 순번·규격·단위와 함께 행으로 만든다', () => {
  const v1 = version('v1', 'REQ-1', [
    item('a', { option: '색상: 빨강' }),
    item('b', { unit: null }),
    item('c', { shop: 'yes24', seller: null, shippingGroupId: 'g2', quantity: 1, discountedUnitPrice: 15000, calculatedAmount: 15000, displayedPayableAmount: 15000 }),
  ]);
  const result = prepare([v1], [{ versionId: 'v1', itemNumbers: [1, 2, 3] }]);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.rows.map((r) => [r.no, r.content, r.spec, r.quantity, r.unit, r.unitPrice, r.amount]), [
    [1, '합성 a', '빨강', 2, '개', 500, 1000],
    [2, '합성 b', null, 2, '개', 500, 1000],
    [3, '합성 c', null, 1, '개', 15000, 15000],
    [4, '배송비', '합성상사', 1, '식', 3000, 3000],
  ]);
  assert.equal(result.total, 20000);
  assert.equal(result.itemCount, 3);
  assert.deepEqual(result.shops, ['G마켓', 'YES24']);
  assert.deepEqual(result.purposes, ['합성 수업 준비물 구입']);
});

test('단가×수량이 금액과 맞지 않으면 1식으로 바꾸고 규격에 원래 수량을 남긴다', () => {
  const v1 = version('v1', 'REQ-1', [
    item('a', { quantity: 3, discountedUnitPrice: null, calculatedAmount: 1000, displayedPayableAmount: 1000, option: '파랑' }),
    item('b', { quantity: 3, unit: '권', discountedUnitPrice: null, calculatedAmount: 1000, displayedPayableAmount: 1000 }),
  ]);
  const result = prepare([v1], [{ versionId: 'v1', itemNumbers: [1, 2] }]);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.rows.slice(0, 2).map((r) => [r.spec, r.quantity, r.unit, r.unitPrice, r.amount]), [
    ['파랑, 3개', 1, '식', 1000, 1000],
    ['3권', 1, '식', 1000, 1000],
  ]);
});

test('확인 전 금액이나 미확정 배송비가 있으면 만들지 않고 이유를 알려 준다', () => {
  const groups = [{ ...CONFIRMED_GROUPS[0], confirmedFee: null, confirmedAt: null }];
  const v1 = version('v1', 'REQ-1', [item('a', { priceVerified: false }), item('b')], { groups });
  const result = prepare([v1], [{ versionId: 'v1', itemNumbers: [1, 2] }]);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'needs-confirmation');
  assert.match(result.details.join('\n'), /REQ-1 1번 품목.*금액/);
  assert.match(result.details.join('\n'), /REQ-1 배송 그룹 .*배송비/);
});

test('검토 차단 사유가 있으면 만들지 않는다', () => {
  const result = prepare([version('v1', 'REQ-1', [item('a')])], []);
  assert.deepEqual([result.ok, result.code], [false, 'export-blocked']);
});

test('여러 요청을 고르면 순번이 이어지고 요청마다 배송비 행을 둔다', () => {
  const v1 = version('v1', 'REQ-1', [item('a')]);
  const v2 = version('v2', 'REQ-2', [item('b')], { purpose: '합성 행사 물품 구입' });
  const result = prepare([v1, v2], [{ versionId: 'v1', itemNumbers: [1] }, { versionId: 'v2', itemNumbers: [1] }]);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.rows.map((r) => [r.no, r.content]), [[1, '합성 a'], [2, '배송비'], [3, '합성 b'], [4, '배송비']]);
  assert.equal(result.total, 8000);
  assert.deepEqual(result.purposes, ['합성 수업 준비물 구입', '합성 행사 물품 구입']);
});

test('엑셀 파일은 업로드 양식처럼 .xls·품목내역 시트·1행 머리글·2행부터 품목이며 금액은 숫자다', () => {
  const v1 = version('v1', 'REQ-1', [item('a', { productName: '=합성 수식 모양' })]);
  const result = prepare([v1], [{ versionId: 'v1', itemNumbers: [1] }]);
  assert.equal(result.ok, true);
  const bytes = buildEdufineXls(result.rows);
  assert.equal(Buffer.from(bytes.slice(0, 8)).toString('hex'), 'd0cf11e0a1b11ae1');
  const { sheetName, rows, recordIds } = readXls(bytes);
  assert.equal(sheetName, '품목내역');
  assert.deepEqual(rows, [
    [...EDUFINE_ITEM_HEADER],
    ['=합성 수식 모양', null, '개', 2, 500],
    ['배송비', '합성상사', '식', 1, 3000],
  ]);
  assert.equal(recordIds.includes(0x06), false, '수식 셀이 없어야 한다');
  assert.throws(() => buildEdufineXls([{ ...result.rows[0], amount: 999 }]), /금액과 다릅니다/);
});

test('품목이 많고 이름이 길어도 .xls에 모두 들어간다', () => {
  const rows = Array.from({ length: 500 }, (_, i) => ({ kind: 'item', no: i + 1, content: `합성 ${i} ${'긴이름'.repeat(i % 90)} 😀`, spec: i % 3 ? `규격 ${i}` : null, quantity: 2, unit: '개', unitPrice: i, amount: i * 2 }));
  assert.deepEqual(readXls(buildEdufineXls(rows)).rows.slice(1), rows.map((r) => [r.content, r.spec, r.unit, r.quantity, r.unitPrice]));
});

test('금액을 숫자와 한글로 함께 쓴다', () => {
  assert.equal(koreanAmount(0), '영');
  assert.equal(koreanAmount(10), '일십');
  assert.equal(koreanAmount(113560), '일십일만삼천오백육십');
  assert.equal(koreanAmount(100000000), '일억');
  assert.equal(koreanAmount(120003000), '일억이천만삼천');
  assert.equal(formalAmount(396000), '금396,000원(금삼십구만육천원)');
});

test('목적 끝 글자의 받침으로 을/를을 고른다', () => {
  assert.equal(withObjectParticle('수업 준비물 구입'), '수업 준비물 구입을');
  assert.equal(withObjectParticle('과학 실험'), '과학 실험을');
  assert.equal(withObjectParticle('체육 대회'), '체육 대회를');
  assert.equal(withObjectParticle('3D 프린터'), '3D 프린터를');
  assert.equal(withObjectParticle('STEAM'), 'STEAM을(를)');
});

test('기안문 본문은 목적·품명·소요예산·구입처·세부내역과 붙임으로 이룬다', () => {
  const v1 = version('v1', 'REQ-1', [
    item('a'), item('b'),
    item('c', { shop: 'yes24', seller: null, shippingGroupId: 'g2', quantity: 1, discountedUnitPrice: 15000, calculatedAmount: 15000, displayedPayableAmount: 15000 }),
  ]);
  const result = prepare([v1], [{ versionId: 'v1', itemNumbers: [1, 2, 3] }]);
  assert.equal(result.ok, true);
  assert.equal(buildDraftText(result), [
    '1. 합성 수업 준비물 구입을 위하여 다음과 같이 물품을 구입하고자 합니다.',
    '  가. 품    명: 합성 a 외 2종',
    '  나. 소요예산: 금20,000원(금이만원)',
    '  다. 구 입 처: G마켓, YES24',
    '  라. 세부내역: 붙임 참조',
    '',
    '붙임  물품 구입 내역 1부.  끝.',
  ].join('\n'));
});

test('품목이 하나면 외 N종을 붙이지 않고 목적이 여럿이면 함께 적는다', () => {
  const v1 = version('v1', 'REQ-1', [item('a')]);
  const v2 = version('v2', 'REQ-2', [item('b')], { purpose: '체육 대회' });
  const one = prepare([v1], [{ versionId: 'v1', itemNumbers: [1] }]);
  assert.match(buildDraftText(one), /품 {4}명: 합성 a\n/);
  const two = prepare([v1, v2], [{ versionId: 'v1', itemNumbers: [1] }, { versionId: 'v2', itemNumbers: [1] }]);
  assert.match(buildDraftText(two), /^1\. 합성 수업 준비물 구입 및 체육 대회를 위하여/);
});
