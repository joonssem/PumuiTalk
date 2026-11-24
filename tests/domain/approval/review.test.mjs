// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyReceivedMessages } from '../../../src/domain/approval/index.ts';
import { evaluateExportSelection, toReviewableVersion } from '../../../src/domain/approval/review.ts';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName: `합성 ${id}`, option: null,
    productUrl: null, quantity: 1, unit: '개', selected: true, originalUnitPrice: null, discountedUnitPrice: 1000,
    displayedOriginalAmount: null, displayedPayableAmount: 1000, discountAmount: null, calculatedAmount: 1000,
    priceSource: 'line-total', priceVerified: true, shippingGroupId: 'g1', displayedShippingFee: 3000, shippingType: 'bundle',
    freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: 'b-a', budgetName: '학교운영비', purpose: null,
    parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [], userVerified: false, ...overrides,
  };
}
const GROUPS = [
  { id: 'g1', shop: 'gmarket', seller: '합성상사', itemIds: [], displayedFee: 3000, freeShippingThreshold: null, expectedFee: 3000, confirmedFee: 3000, confirmedAt: 'x', budgetId: 'b-a' },
  { id: 'g2', shop: 'gmarket', seller: '다른상사', itemIds: [], displayedFee: 2500, freeShippingThreshold: null, expectedFee: 2500, confirmedFee: null, confirmedAt: null, budgetId: null },
];
function message(requestId, items = [item('i1'), item('i2'), item('i3', { shippingGroupId: 'g2', priceVerified: false, calculatedAmount: 700 })]) {
  const built = buildPurchaseMessage({ purpose: '합성', requestId, items, shippingGroups: GROUPS });
  assert.equal(built.ok, true);
  return built.message;
}
const version = (versionId, overrides = {}) => ({
  versionId, requestId: 'REQ-1', status: 'new', message: message(overrides.requestId ?? 'REQ-1'),
  receivedAt: '2026-12-01T09:00:00+09:00', ...overrides,
});
const codes = (issues) => issues.map((issue) => issue.code);

test('a clean selection can be exported and counts confirmed shipping once per group', () => {
  const review = evaluateExportSelection([version('v1')], [{ versionId: 'v1', itemNumbers: [1, 2] }]);
  assert.equal(review.canExport, true);
  assert.deepEqual(review.blockers, []);
  assert.deepEqual(review.warnings, []);
  assert.deepEqual(review.lines.map((l) => [l.item.number, l.budgetName, l.receiveTimeKnown]), [[1, '학교운영비', true], [2, '학교운영비', true]]);
  assert.deepEqual(review.totals, {
    confirmedAmount: 2000, unconfirmedAmount: 0, unconfirmedCount: 0, unknownAmountCount: 0,
    shippingConfirmed: 3000, shippingConfirmedGroups: 1, shippingUnconfirmedGroups: 0, confirmedTotal: 5000,
  });
});

test('selecting nothing is blocked', () => {
  for (const selections of [[], [{ versionId: 'v1', itemNumbers: [] }]]) {
    const review = evaluateExportSelection([version('v1')], selections);
    assert.equal(review.canExport, false);
    assert.ok(codes(review.blockers).includes('empty-selection'), JSON.stringify(selections));
  }
  assert.ok(codes(evaluateExportSelection([version('v1')], [{ versionId: 'v1', itemNumbers: [] }]).blockers).includes('empty-item-selection'));
});

test('two versions of the same V1 request number cannot be selected together, and the other version is preserved', () => {
  const original = version('v-old');
  const resent = version('v-new', { status: 'resend' });
  const decisions = [{ versionId: 'v-new', resendConfirmed: true }];
  const both = evaluateExportSelection([original, resent],
    [{ versionId: 'v-old', itemNumbers: [1] }, { versionId: 'v-new', itemNumbers: [2] }], decisions);
  assert.equal(both.canExport, false);
  const dup = both.blockers.find((b) => b.code === 'duplicate-request-version');
  assert.equal(dup.requestId, 'REQ-1');
  const one = evaluateExportSelection([original, resent], [{ versionId: 'v-new', itemNumbers: [1, 2] }], decisions);
  assert.equal(one.canExport, true);
  // 재전송 원본은 삭제·병합되지 않고 보존 목록에 남는다.
  assert.deepEqual(one.preservedVersionIds, ['v-old']);
  // 요청번호가 없는 버전(자유 형식)끼리는 같은 요청으로 보지 않는다.
  const free = [version('f1', { requestId: null, status: 'review', message: null }), version('f2', { requestId: null, status: 'review', message: null })];
  const freeReview = evaluateExportSelection(free, [{ versionId: 'f1', itemNumbers: [] }, { versionId: 'f2', itemNumbers: [] }],
    [{ versionId: 'f1', reviewConfirmed: true }, { versionId: 'f2', reviewConfirmed: true }]);
  assert.ok(!codes(freeReview.blockers).includes('duplicate-request-version'));
});

test('review-needed and unconfirmed resend versions are blocked until confirmed', () => {
  const versions = [version('r1', { status: 'review' }), version('s1', { status: 'resend', requestId: 'REQ-2', message: message('REQ-2') }),
    version('rs', { status: 'review', isResend: true, requestId: 'REQ-3', message: message('REQ-3') })];
  const selections = versions.map((v) => ({ versionId: v.versionId, itemNumbers: [1] }));
  const blocked = evaluateExportSelection(versions, selections);
  assert.deepEqual(codes(blocked.blockers).sort(), ['resend-unconfirmed', 'resend-unconfirmed', 'review-unconfirmed', 'review-unconfirmed']);
  // 차단 중에도 안내용 lines·totals는 계산한다.
  assert.equal(blocked.lines.length, 3);
  const partial = evaluateExportSelection(versions, selections, [
    { versionId: 'r1', reviewConfirmed: true }, { versionId: 's1', resendConfirmed: true }, { versionId: 'rs', reviewConfirmed: true },
  ]);
  assert.deepEqual(codes(partial.blockers), ['resend-unconfirmed']);
  assert.equal(partial.blockers[0].versionId, 'rs');
  const allConfirmed = evaluateExportSelection(versions, selections, [
    { versionId: 'r1', reviewConfirmed: true }, { versionId: 's1', resendConfirmed: true },
    { versionId: 'rs', reviewConfirmed: true, resendConfirmed: true },
  ]);
  assert.equal(allConfirmed.canExport, true);
  // 마지막 결정이 우선한다.
  const revoked = evaluateExportSelection([versions[0]], [selections[0]], [{ versionId: 'r1', reviewConfirmed: true }, { versionId: 'r1', reviewConfirmed: false }]);
  assert.deepEqual(codes(revoked.blockers), ['review-unconfirmed']);
});

test('an unknown receive time is only a warning', () => {
  for (const receivedAt of [null, '', '알 수 없음']) {
    const review = evaluateExportSelection([version('v1', { receivedAt })], [{ versionId: 'v1', itemNumbers: [1, 2] }]);
    assert.equal(review.canExport, true, String(receivedAt));
    assert.deepEqual(codes(review.warnings), ['receive-time-unknown']);
    assert.equal(review.lines[0].receiveTimeKnown, false);
  }
});

test('unconfirmed shipping is a warning and excluded; partial confirmed groups are counted once with a warning', () => {
  const review = evaluateExportSelection([version('v1')], [{ versionId: 'v1', itemNumbers: [1, 3] }]);
  assert.equal(review.canExport, true);
  assert.deepEqual(codes(review.warnings).sort(), ['amount-unconfirmed', 'shipping-partial-selection', 'shipping-unconfirmed']);
  assert.equal(review.warnings.find((w) => w.code === 'shipping-unconfirmed').groupLabel, 'G2');
  assert.deepEqual(review.totals, {
    confirmedAmount: 1000, unconfirmedAmount: 700, unconfirmedCount: 1, unknownAmountCount: 0,
    shippingConfirmed: 3000, shippingConfirmedGroups: 1, shippingUnconfirmedGroups: 1, confirmedTotal: 4000,
  });
  // 그룹 없는 행의 확정되지 않은 배송비와 미확인 금액도 경고한다.
  const loose = message('REQ-9', [item('x', { shippingGroupId: null, shippingType: 'free', calculatedAmount: null, discountedUnitPrice: null })]);
  const looseReview = evaluateExportSelection([version('v9', { requestId: 'REQ-9', message: loose })], [{ versionId: 'v9', itemNumbers: [1] }]);
  assert.deepEqual(codes(looseReview.warnings).sort(), ['amount-unknown', 'shipping-unconfirmed']);
  assert.equal(looseReview.totals.unknownAmountCount, 1);
  assert.equal(looseReview.totals.confirmedTotal, 0);
});

test('structural selection errors are blocked', () => {
  const versions = [version('v1'), version('free', { requestId: null, status: 'review', message: null })];
  const review = evaluateExportSelection(versions, [
    { versionId: 'v1', itemNumbers: [1, 1, 9] },
    { versionId: 'v1', itemNumbers: [2] },
    { versionId: 'zz', itemNumbers: [1] },
    { versionId: 'free', itemNumbers: [1] },
  ], [{ versionId: 'free', reviewConfirmed: true }]);
  assert.deepEqual(codes(review.blockers).sort(),
    ['duplicate-item', 'duplicate-selection', 'not-structured', 'unknown-item', 'unknown-version']);
  assert.deepEqual(review.lines.map((l) => l.item.number), [1]);
});

test('inputs are not mutated and versions come straight from the classifier', () => {
  const built = buildPurchaseMessage({ purpose: '합성', requestId: 'REQ-7', items: [item('i1')], shippingGroups: GROUPS });
  const [first, second, chat] = classifyReceivedMessages([
    { sourceId: 'db', messageKey: 'k1', title: '(품의) 합성', body: built.text },
    { sourceId: 'db', messageKey: 'k2', title: '(품의) 합성', body: built.text },
    { sourceId: 'db', messageKey: 'k3', title: '잡담', body: '합성 일반 대화' },
  ], [], { titleFallback: 'none' });
  assert.equal(toReviewableVersion(chat, 'k3', null), null);
  const versions = [toReviewableVersion(first, 'k1', '2026-12-01T09:00:00Z'), toReviewableVersion(second, 'k2', null)];
  assert.deepEqual(versions.map((v) => [v.status, v.isResend, v.requestId]), [['new', false, 'REQ-7'], ['resend', true, 'REQ-7']]);
  const selections = [{ versionId: 'k2', itemNumbers: [1] }];
  const decisions = [{ versionId: 'k2', resendConfirmed: true }];
  const snapshot = JSON.stringify([versions, selections, decisions]);
  const review = evaluateExportSelection(versions, selections, decisions);
  assert.equal(review.canExport, true);
  assert.deepEqual(codes(review.warnings), ['receive-time-unknown']);
  assert.deepEqual(review.preservedVersionIds, ['k1']);
  assert.equal(JSON.stringify([versions, selections, decisions]), snapshot);
});
