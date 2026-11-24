// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { requestDepartments } from '../../src/domain/purchase/request-department.ts';
import { checksum, formatEndLine } from '../../src/messenger/format.ts';
import { buildPurchaseMessage, parsePurchaseMessage } from '../../src/messenger/index.ts';

function item(id) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName: `합성 ${id}`, option: null,
    productUrl: null, quantity: 2, unit: '개', selected: true, originalUnitPrice: null, discountedUnitPrice: 500,
    displayedOriginalAmount: null, displayedPayableAmount: 1000, discountAmount: null, calculatedAmount: 1000,
    priceSource: 'line-total', priceVerified: true, shippingGroupId: null, displayedShippingFee: 0, shippingType: 'free',
    freeShippingThreshold: null, shippingFeeConfirmed: true, budgetId: null, budgetName: '학교운영비', purpose: null,
    parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [], userVerified: false,
  };
}
const BASE = { purpose: '합성 목적', requestId: 'REQ-DEPT-1', items: [item('a'), item('b')], shippingGroups: [] };

// 요청 부서 기능 이전 V1 빌더가 같은 입력으로 만든 본문(확인값 포함)을 그대로 고정한다.
const LEGACY_V1 = [
  '(품의) 합성 목적', '품의톡 형식: V1', '요청번호: REQ-DEPT-1', '', '[예산] 학교운영비',
  '1. 상품명: 합성 a', '   쇼핑몰: G마켓', '   판매업체: 합성상사', '   수량: 2개', '   단가: 500원', '   상품금액: 1,000원', '   배송: 무료',
  '2. 상품명: 합성 b', '   쇼핑몰: G마켓', '   판매업체: 합성상사', '   수량: 2개', '   단가: 500원', '   상품금액: 1,000원', '   배송: 무료',
  '소계: 확인 2,000원 · 확인 전 0원 (0개) · 미확인 0개 · 배송비 확인 0원', '', '[합계]',
  '상품금액 확인: 2,000원', '상품금액 확인 전: 0원 (0개)', '상품금액 미확인: 0개', '배송비 확인: 0원 (0개 그룹)', '배송비 미확인: 0개 그룹',
  '확인 금액 합계: 2,000원', '확인 전 포함 합계: 2,000원',
  '※ 미확인 금액과 확인 전 배송비는 합계에 넣지 않았습니다. 확인 전 포함 합계는 참고용입니다.', '',
  '[끝] 품목 2개 · 확인값 35319e43',
].join('\n');

/** 머리 줄 하나를 바꾸고 확인값을 다시 계산해, 부서 값 검증만 따로 본다. */
function withHeader(text, replace) {
  const lines = text.split('\n');
  const body = replace(lines.slice(0, -1));
  return [...body, formatEndLine(2, checksum(body))].join('\n');
}

test('without a department the legacy V1 body and checksum are unchanged', () => {
  for (const requestDepartment of [undefined, null]) {
    const built = buildPurchaseMessage({ ...BASE, requestDepartment });
    assert.equal(built.ok, true);
    assert.equal(built.text, LEGACY_V1);
    assert.equal('requestDepartment' in built.message, false);
  }
  const parsed = parsePurchaseMessage(LEGACY_V1);
  assert.equal(parsed.status, 'parsed');
  assert.equal('requestDepartment' in parsed.message, false);
  assert.deepEqual(parsed.message, buildPurchaseMessage(BASE).message);
});

test('a selected department is shown as its fixed label and code, and the checksum is recomputed', () => {
  const built = buildPurchaseMessage({ ...BASE, requestDepartment: 'grade-3' });
  assert.equal(built.ok, true);
  const lines = built.text.split('\n');
  assert.deepEqual(lines.slice(0, 4), ['(품의) 합성 목적', '품의톡 형식: V1', '요청번호: REQ-DEPT-1', '요청 부서: 3학년 (grade-3)']);
  assert.deepEqual(lines.filter((l) => l !== '요청 부서: 3학년 (grade-3)').slice(0, -1), LEGACY_V1.split('\n').slice(0, -1));
  assert.notEqual(lines.at(-1), LEGACY_V1.split('\n').at(-1));
  assert.equal(lines.at(-1), formatEndLine(2, checksum(lines.slice(0, -1))));
  assert.equal(built.message.requestDepartment, 'grade-3');
});

test('every supported department round-trips', () => {
  for (const [code, label] of Object.entries(requestDepartments)) {
    const built = buildPurchaseMessage({ ...BASE, requestDepartment: code });
    assert.ok(built.text.includes(`\n요청 부서: ${label} (${code})\n`), code);
    const parsed = parsePurchaseMessage(built.text);
    assert.equal(parsed.status, 'parsed', code);
    assert.deepEqual(parsed.message, built.message, code);
  }
});

test('names, accounts and free text are refused as a department by the builder', () => {
  for (const value of ['합성 교사', 'synthetic.teacher01', '3학년', 'GRADE-3', ' grade-3', '', '__proto__', 'toString', 3, {}]) {
    const built = buildPurchaseMessage({ ...BASE, requestDepartment: value });
    assert.deepEqual([built.ok, built.code], [false, 'invalid-request-department'], String(value));
  }
});

test('unsupported or malformed department lines are sent to review', () => {
  const selected = buildPurchaseMessage({ ...BASE, requestDepartment: 'grade-3' }).text;
  const cases = [
    (lines) => lines.map((l) => (l.startsWith('요청 부서:') ? '요청 부서: 합성 교사' : l)),
    (lines) => lines.map((l) => (l.startsWith('요청 부서:') ? '요청 부서: 3학년 (grade-4)' : l)),
    (lines) => lines.map((l) => (l.startsWith('요청 부서:') ? '요청 부서: grade-3' : l)),
    (lines) => lines.map((l) => (l.startsWith('요청 부서:') ? '요청 부서: 7학년 (grade-7)' : l)),
    (lines) => lines.map((l) => (l.startsWith('요청 부서:') ? '요청 부서: 미확인' : l)),
    (lines) => [...lines.slice(0, 4), '요청 부서: 4학년 (grade-4)', ...lines.slice(4)],
  ];
  for (const [index, replace] of cases.entries()) {
    const parsed = parsePurchaseMessage(withHeader(selected, replace));
    assert.equal(parsed.status, 'review', `case ${index}`);
    assert.deepEqual(parsed.reasons.map((r) => r.code), ['unsupported-department'], `case ${index}`);
    if (index < 5) assert.equal('requestDepartment' in parsed.message, false, `case ${index}`);
  }
  // 부서 줄이 예산 구간 뒤에 있으면 형식에 없는 줄로 본다.
  const misplaced = parsePurchaseMessage(withHeader(LEGACY_V1, (lines) => [...lines.slice(0, 6), '요청 부서: 3학년 (grade-3)', ...lines.slice(6)]));
  assert.equal(misplaced.status, 'review');
  assert.ok(misplaced.reasons.some((r) => r.code === 'unrecognized-line'));
});

test('changing the department after sending breaks the checksum', () => {
  const selected = buildPurchaseMessage({ ...BASE, requestDepartment: 'grade-3' }).text;
  const tampered = parsePurchaseMessage(selected.replace('요청 부서: 3학년 (grade-3)', '요청 부서: 4학년 (grade-4)'));
  assert.equal(tampered.status, 'review');
  assert.deepEqual(tampered.reasons.map((r) => r.code), ['checksum-mismatch']);
  const removed = parsePurchaseMessage(selected.replace('요청 부서: 3학년 (grade-3)\n', ''));
  assert.deepEqual(removed.reasons.map((r) => r.code), ['checksum-mismatch']);
});
