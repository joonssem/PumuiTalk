// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyReceivedMessages } from '../../src/domain/approval/index.ts';
import { checksum, formatEndLine } from '../../src/messenger/format.ts';
import { evaluateExportSelection, toReviewableVersion } from '../../src/domain/approval/review.ts';
import { APPROVAL_SHEET_NAMES, ITEM_SHEET_HEADER, buildApprovalExportWorkbook } from '../../src/export/approval-data.ts';
import { buildPurchaseMessage } from '../../src/messenger/index.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName: `합성 ${id}`, option: null,
    productUrl: `https://example.test/${id}`, quantity: 2, unit: '개', selected: true, originalUnitPrice: null,
    discountedUnitPrice: 500, displayedOriginalAmount: null, displayedPayableAmount: 1000, discountAmount: null,
    calculatedAmount: 1000, priceSource: 'line-total', priceVerified: true, shippingGroupId: 'g1', displayedShippingFee: 3000,
    shippingType: 'bundle', freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: 'b-a', budgetName: '학교운영비',
    purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [], userVerified: false,
    ...overrides,
  };
}
const GROUPS = [
  { id: 'g1', shop: 'gmarket', seller: '합성상사', itemIds: [], displayedFee: 3000, freeShippingThreshold: null, expectedFee: 3000, confirmedFee: 3000, confirmedAt: 'x', budgetId: 'b-a' },
  { id: 'g2', shop: 'yes24', seller: null, itemIds: [], displayedFee: 2500, freeShippingThreshold: null, expectedFee: 2500, confirmedFee: null, confirmedAt: null, budgetId: null },
];
function version(versionId, requestId, items, overrides = {}) {
  const built = buildPurchaseMessage({ purpose: `합성 목적 ${requestId}`, requestId, items, shippingGroups: GROUPS });
  assert.equal(built.ok, true);
  return { versionId, requestId, status: 'new', message: built.message, receivedAt: '2026-12-01T00:30:00Z', ...overrides };
}
const V1 = version('v1', 'REQ-1', [
  item('a'), item('b'),
  item('c', { shop: 'yes24', seller: null, shippingGroupId: 'g2', priceVerified: false, calculatedAmount: 700, discountedUnitPrice: 350, budgetId: 'b-b', budgetName: '교육활동비' }),
]);
const V2 = version('v2', 'REQ-2', [
  item('d', { shippingGroupId: null, shippingType: 'free', calculatedAmount: null, discountedUnitPrice: null, quantity: null, unit: null, budgetId: null, budgetName: null }),
], { receivedAt: null });
const VERSIONS = [V1, V2];
const SELECTIONS = [{ versionId: 'v1', itemNumbers: [1, 2, 3] }, { versionId: 'v2', itemNumbers: [1] }];
const sheet = (workbook, name) => workbook.sheets.find((s) => s.name === name);
const column = (name) => ITEM_SHEET_HEADER.indexOf(name);

test('a blocked review is refused without building a workbook', () => {
  const review = evaluateExportSelection(VERSIONS, []);
  assert.equal(review.canExport, false);
  const result = buildApprovalExportWorkbook(review, VERSIONS);
  assert.deepEqual([result.ok, result.code, result.workbook], [false, 'export-blocked', undefined]);
  assert.deepEqual(result.blockers.map((b) => b.code), ['empty-selection']);
});

test('the workbook has fixed sheets and the item header from the approval format', () => {
  const result = buildApprovalExportWorkbook(evaluateExportSelection(VERSIONS, SELECTIONS), VERSIONS, { requesters: { v1: '합성 교사 A' } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.workbook.sheets.map((s) => s.name), APPROVAL_SHEET_NAMES);
  assert.deepEqual(APPROVAL_SHEET_NAMES, ['품의 품목', '합계', '검토 경고']);
  assert.deepEqual(sheet(result.workbook, '품의 품목').rows[0], ITEM_SHEET_HEADER);
  assert.deepEqual(ITEM_SHEET_HEADER, ['번호', '요청번호', '요청자', '요청 부서', '수신 시각', '예산', '목적', '쇼핑몰', '업체', '상품', '옵션',
    '단위', '수량', '단가', '상품금액', '금액 상태', '배송', '배송비', 'URL', '비고']);
  for (const s of result.workbook.sheets) {
    for (const row of s.rows) for (const cell of row) assert.ok(cell === null || typeof cell === 'string' || Number.isSafeInteger(cell), `${s.name}: ${cell}`);
  }
});

test('item rows carry budget, shop, receive time and amount status; unknowns are never guessed', () => {
  const { workbook } = buildApprovalExportWorkbook(evaluateExportSelection(VERSIONS, SELECTIONS), VERSIONS, { requesters: { v1: '합성 교사 A' } });
  const rows = sheet(workbook, '품의 품목').rows.slice(1).filter((row) => row[column('번호')] !== null);
  assert.equal(rows.length, 4);
  const [a, , c, d] = rows;
  const get = (row, name) => row[column(name)];
  assert.deepEqual([get(a, '번호'), get(a, '요청번호'), get(a, '요청자'), get(a, '수신 시각'), get(a, '예산'), get(a, '목적')],
    [1, 'REQ-1', '합성 교사 A', '2026-12-01 09:30:00', '학교운영비', '합성 목적 REQ-1']);
  assert.deepEqual([get(a, '쇼핑몰'), get(a, '업체'), get(a, '상품'), get(a, '단위'), get(a, '수량'), get(a, '단가'), get(a, '상품금액'), get(a, '금액 상태')],
    ['G마켓', '합성상사', '합성 a', '개', 2, 500, 1000, '확인']);
  assert.equal(get(a, '배송'), '그룹 G1');
  assert.equal(get(a, 'URL'), 'https://example.test/a');
  assert.deepEqual([get(c, '쇼핑몰'), get(c, '업체'), get(c, '예산'), get(c, '상품금액'), get(c, '금액 상태')], ['YES24', null, '교육활동비', 700, '확인 전']);
  // 요청자를 모르면 추측하지 않고 미확인, 수신 시각도 미확인으로 쓴다.
  assert.deepEqual([get(d, '요청자'), get(d, '수신 시각'), get(d, '예산')], ['미확인', '미확인', '예산 미지정']);
  assert.deepEqual([get(d, '수량'), get(d, '단가'), get(d, '상품금액'), get(d, '금액 상태')], [null, null, null, '미확인']);
  assert.equal(get(d, '배송'), '개별 무료 (확인 전)');
  // 품목 행에는 배송비를 반복하지 않는다.
  assert.ok(rows.every((row) => get(row, '배송비') === null));
});

test('each shipping group appears once; only confirmed fees are numbers and they match the confirmed total', () => {
  const review = evaluateExportSelection(VERSIONS, SELECTIONS);
  const { workbook } = buildApprovalExportWorkbook(review, VERSIONS);
  const rows = sheet(workbook, '품의 품목').rows.slice(1);
  const shippingRows = rows.filter((row) => row[column('번호')] === null);
  assert.deepEqual(shippingRows.map((row) => [row[column('요청번호')], row[column('배송')], row[column('배송비')], row[column('금액 상태')], row[column('비고')]]), [
    ['REQ-1', '그룹 G1', 3000, '확인', '품목 1, 2 · 부담 예산 학교운영비'],
    ['REQ-1', '그룹 G2', null, '확인 전', '품목 3 · 부담 예산 미지정 · 표시 2,500원 · 미확정, 합계 제외'],
  ]);
  const sum = rows.reduce((total, row) => total + (row[column('배송비')] ?? 0), 0);
  assert.equal(sum, review.totals.shippingConfirmed);
});

test('the summary sheet repeats the review totals and the warnings sheet lists every warning', () => {
  const review = evaluateExportSelection(VERSIONS, SELECTIONS);
  const { workbook } = buildApprovalExportWorkbook(review, VERSIONS);
  assert.deepEqual(sheet(workbook, '합계').rows, [
    ['항목', '금액', '건수'],
    ['확인 상품금액', 2000, null],
    ['확인 전 상품금액 (합계 제외)', 700, 1],
    ['미확인 상품금액 (합계 제외)', null, 1],
    ['확정 배송비', 3000, 1],
    ['미확정 배송 그룹 (합계 제외)', null, 1],
    ['확인 합계', 5000, null],
  ]);
  const warnings = sheet(workbook, '검토 경고').rows;
  assert.deepEqual(warnings[0], ['구분', '요청번호', '품목 번호', '배송 그룹', '내용']);
  assert.equal(warnings.length - 1, review.warnings.length);
  assert.ok(warnings.some((row) => row[0] === '수신 시각 미확인' && row[1] === 'REQ-2'));
  assert.ok(warnings.some((row) => row[0] === '배송비 미확정' && row[3] === 'G2'));
});

test('a partial confirmed group still adds its fee once, and missing versions are refused', () => {
  const review = evaluateExportSelection(VERSIONS, [{ versionId: 'v1', itemNumbers: [1] }]);
  const { workbook } = buildApprovalExportWorkbook(review, VERSIONS);
  const shippingRows = sheet(workbook, '품의 품목').rows.slice(1).filter((row) => row[column('번호')] === null);
  assert.deepEqual(shippingRows.map((row) => [row[column('배송비')], row[column('비고')]]), [[3000, '품목 1 · 부담 예산 학교운영비 · 그룹 일부만 선택']]);
  const missing = buildApprovalExportWorkbook(review, [V2]);
  assert.deepEqual([missing.ok, missing.code], [false, 'version-missing']);
});

test('inputs are not mutated', () => {
  const review = evaluateExportSelection(VERSIONS, SELECTIONS);
  const options = { requesters: { v1: '합성 교사 A' } };
  const snapshot = JSON.stringify([review, VERSIONS, options]);
  buildApprovalExportWorkbook(review, VERSIONS, options);
  assert.equal(JSON.stringify([review, VERSIONS, options]), snapshot);
});

test('요청 부서 열에 공통 부서명만 내보내고 목록 외 값은 포함하지 않는다', () => {
  const versions = [
    { ...V1, message: { ...V1.message, requestDepartment: 'grade-2' } },
    { ...V2, message: { ...V2.message, requestDepartment: '가짜개인이름' } },
  ];
  const result = buildApprovalExportWorkbook(evaluateExportSelection(versions, SELECTIONS), versions);
  assert.equal(result.ok, true);
  const rows = sheet(result.workbook, '품의 품목').rows.slice(1);
  assert.deepEqual(rows.filter(row => row[column('번호')] !== null).map(row => row[column('요청 부서')]), ['2학년', '2학년', '2학년', '확인 필요']);
  assert.doesNotMatch(JSON.stringify(result.workbook), /가짜개인이름/);
});

test('수신한 V1의 목록 밖 부서값은 원문을 내보내지 않고 확인 필요로 표시한다', () => {
  const built = buildPurchaseMessage({
    purpose: '합성 목적', requestId: 'REQ-DEPT-INVALID', requestDepartment: 'grade-2',
    items: [item('privacy', { shippingGroupId: null })], shippingGroups: [],
  });
  assert.equal(built.ok, true);
  const lines = built.text.split('\n').slice(0, -1).map(line => line.startsWith('요청 부서:') ? '요청 부서: 가짜개인이름' : line);
  const raw = [...lines, formatEndLine(1, checksum(lines))].join('\n');
  const [classified] = classifyReceivedMessages([{ sourceId: 'synthetic', messageKey: '1', title: '(품의) 합성 목적', body: raw }], [], { titleFallback: 'none' });
  assert.equal(classified.status, 'review');
  const version = toReviewableVersion(classified, 'invalid-department', null);
  const selections = [{ versionId: version.versionId, itemNumbers: [1] }];
  const review = evaluateExportSelection([version], selections, [{ versionId: version.versionId, reviewConfirmed: true }]);
  const result = buildApprovalExportWorkbook(review, [version]);
  assert.equal(result.ok, true);
  assert.equal(sheet(result.workbook, '품의 품목').rows[1][column('요청 부서')], '확인 필요');
  assert.doesNotMatch(JSON.stringify(result.workbook), /가짜개인이름/);
});
