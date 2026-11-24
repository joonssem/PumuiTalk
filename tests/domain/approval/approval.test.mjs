// 모든 입력은 합성 데이터이다. 실제 젠투 DB 값이나 실제 메시지를 쓰지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyReceivedMessages, isPurchaseTitle, toKnownMessage } from '../../../src/domain/approval/index.ts';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';

function v1(requestId, productName = '합성 연필') {
  const item = {
    id: 'i1', importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName, option: null,
    productUrl: null, quantity: 1, unit: '개', selected: true, originalUnitPrice: null, discountedUnitPrice: 1000,
    displayedOriginalAmount: null, displayedPayableAmount: 1000, discountAmount: null, calculatedAmount: 1000,
    priceSource: 'line-total', priceVerified: true, shippingGroupId: null, displayedShippingFee: null,
    shippingType: 'unknown', freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: null, budgetName: null,
    purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [], userVerified: false,
  };
  const built = buildPurchaseMessage({ purpose: '합성 수업 준비', requestId, items: [item], shippingGroups: [] });
  assert.equal(built.ok, true);
  return built.text;
}
const TITLE = '(품의) 합성 수업 준비';
const msg = (messageKey, body, title = TITLE, sourceId = 'db-A') => ({ sourceId, messageKey, title, body });
const NONE = { titleFallback: 'none' };
const FIRST = { titleFallback: 'body-first-line' };
const PRIVATE = '합성 일반 대화: 오늘 점심 같이 드실래요? 010-0000-0000';

test('a valid V1 message with a purchase title is new and becomes a known-message candidate', () => {
  const body = v1('REQ-1');
  const [result] = classifyReceivedMessages([msg('k1', body)], [], NONE);
  assert.equal(result.status, 'new');
  assert.equal(result.requestId, 'REQ-1');
  assert.match(result.checksum, /^[0-9a-f]{8}$/);
  assert.equal(result.parse.status, 'parsed');
  assert.deepEqual([result.reviewReasons, result.warnings, result.relatedMessages], [[], [], []]);
  assert.deepEqual(toKnownMessage(result), { sourceId: 'db-A', messageKey: 'k1', requestId: 'REQ-1', checksum: result.checksum });
});

test('purchase title variants are recognized after NFKC and bracket space normalization', () => {
  for (const title of ['(품의) x', '[품의] x', '{품의} x', '<품의> x', '（품의）x', '【 품의 】x', '［ 품의 ］x', '  ( 품의 ) x']) {
    assert.equal(isPurchaseTitle(title), true, title);
  }
  for (const title of [null, '', '품의 x', '(품의서) x', 're: (품의) x']) assert.equal(isPurchaseTitle(title), false, String(title));
});

test('general messages never carry their body, and duplicates never return the original text', () => {
  const body = v1('REQ-1');
  const results = classifyReceivedMessages([
    msg('k-chat', PRIVATE, '점심 약속'),
    msg('k-chat', PRIVATE, '점심 약속'),
    msg('k1', body),
    msg('k1', body),
  ], [{ sourceId: 'db-A', messageKey: 'k-known', requestId: null, checksum: null }], NONE);
  assert.deepEqual(results[0], { status: 'not-purchase', sourceId: 'db-A', messageKey: 'k-chat' });
  assert.deepEqual(results[1], { status: 'duplicate', sourceId: 'db-A', messageKey: 'k-chat', duplicateOf: 'batch' });
  assert.deepEqual(results[3], { status: 'duplicate', sourceId: 'db-A', messageKey: 'k1', duplicateOf: 'batch' });
  for (const result of [results[0], results[1], results[3]]) {
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes('점심') && !serialized.includes('010-') && !serialized.includes('합성 연필'), serialized);
    assert.equal(toKnownMessage(result), null);
  }
  const [knownDuplicate] = classifyReceivedMessages([msg('k-known', body)], [{ sourceId: 'db-A', messageKey: 'k-known', requestId: 'REQ-0', checksum: null }], NONE);
  assert.deepEqual(knownDuplicate, { status: 'duplicate', sourceId: 'db-A', messageKey: 'k-known', duplicateOf: 'known' });
});

test('the same message key from a different source is not an automatic duplicate', () => {
  const body = v1('REQ-1');
  const [a, b] = classifyReceivedMessages([msg('k1', body, TITLE, 'db-A'), msg('k1', body, TITLE, 'db-B')], [], NONE);
  assert.equal(a.status, 'new');
  assert.equal(b.status, 'resend');
  assert.deepEqual(b.relatedMessages, [{ sourceId: 'db-A', messageKey: 'k1' }]);
});

test('the same V1 request number under a different message key is a resend warning', () => {
  const body = v1('REQ-1');
  const changed = v1('REQ-1', '합성 지우개');
  const known = [{ sourceId: 'db-A', messageKey: 'k-old', requestId: 'REQ-1', checksum: classifyReceivedMessages([msg('x', body)], [], NONE)[0].checksum }];
  const [same, edited] = classifyReceivedMessages([msg('k2', body), msg('k3', changed)], known, NONE);
  assert.equal(same.status, 'resend');
  const sameWarning = same.warnings.find((w) => w.code === 'resend');
  assert.deepEqual([sameWarning.relatedMessages, sameWarning.contentChanged], [[{ sourceId: 'db-A', messageKey: 'k-old' }], false]);
  // 앞선 배치 항목도 재전송 비교 대상이고, 내용이 다르면 contentChanged가 true다.
  assert.equal(edited.status, 'resend');
  const editedWarning = edited.warnings.find((w) => w.code === 'resend');
  assert.deepEqual(editedWarning.relatedMessages, [{ sourceId: 'db-A', messageKey: 'k-old' }, { sourceId: 'db-A', messageKey: 'k2' }]);
  assert.equal(editedWarning.contentChanged, true);
  // 확인값이 없는 기록과만 비교되면 내용 변경 여부를 알 수 없다.
  const [unknown] = classifyReceivedMessages([msg('k4', body)], [{ sourceId: 'db-A', messageKey: 'k-old', requestId: 'REQ-1', checksum: null }], NONE);
  assert.equal(unknown.warnings[0].contentChanged, null);
});

test('titleFallback none vs body-first-line changes how an empty title is treated', () => {
  const body = v1('REQ-1');
  for (const title of [null, '', '   ']) {
    const [strict] = classifyReceivedMessages([msg('k1', body, title)], [], NONE);
    assert.equal(strict.status, 'review', String(title));
    assert.deepEqual(strict.reviewReasons.map((r) => r.code), ['missing-title']);
    const [fallback] = classifyReceivedMessages([msg('k1', body, title)], [], FIRST);
    assert.equal(fallback.status, 'new', String(title));
    assert.deepEqual(fallback.warnings, []);
  }
  // 빈 제목의 일반 메시지는 두 옵션 모두 품의가 아니다.
  for (const options of [NONE, FIRST]) {
    assert.deepEqual(classifyReceivedMessages([msg('k9', PRIVATE, null)], [], options)[0],
      { status: 'not-purchase', sourceId: 'db-A', messageKey: 'k9' });
  }
  // 제목이 있으면 fallback 옵션과 관계없이 제목을 쓴다.
  const [titled] = classifyReceivedMessages([msg('k1', body, '회의 자료')], [], FIRST);
  assert.deepEqual(titled.reviewReasons.map((r) => r.code), ['title-not-purchase']);
  assert.throws(() => classifyReceivedMessages([], [], {}), TypeError);
});

test('title and body mismatches go to review instead of being dropped', () => {
  const body = v1('REQ-1');
  const [titleOnly, bodyOnly] = classifyReceivedMessages([
    msg('k1', '연필 10자루 부탁드립니다.', '(품의) 연필'),
    msg('k2', body, '연필 구입 건'),
  ], [], NONE);
  const [differs] = classifyReceivedMessages([msg('k3', body, '【품의】 합성 수업 준비')], [], NONE);
  assert.equal(titleOnly.status, 'review');
  assert.deepEqual(titleOnly.reviewReasons.map((r) => r.code), ['body-not-purchase']);
  assert.equal(titleOnly.parse.status, 'not-purchase');
  assert.equal(titleOnly.parse.text, '연필 10자루 부탁드립니다.');
  assert.equal(bodyOnly.status, 'review');
  assert.deepEqual(bodyOnly.reviewReasons.map((r) => r.code), ['title-not-purchase']);
  assert.equal(bodyOnly.parse.status, 'parsed');
  // 다른 괄호 변형의 제목은 통과하되 본문 첫 줄과 다르다고 경고한다.
  assert.equal(differs.status, 'new');
  assert.deepEqual(differs.warnings.map((w) => w.code), ['title-differs']);
});

test('parse review, free-form and truncated messages are review with parse codes and the raw text', () => {
  const body = v1('REQ-1');
  const truncated = body.split('\n').slice(0, 8).join('\n');
  const [cut, free] = classifyReceivedMessages([
    msg('k1', truncated),
    msg('k2', '(품의) 연필 사 주세요\n연필 10자루', '(품의) 연필 사 주세요'),
  ], [], NONE);
  assert.equal(cut.status, 'review');
  assert.equal(cut.reviewReasons[0].code, 'parse-review');
  assert.ok(cut.reviewReasons[0].parseCodes.includes('truncated'));
  assert.equal(cut.requestId, 'REQ-1');
  assert.equal(cut.checksum, null);
  assert.equal(cut.parse.text, truncated);
  assert.equal(free.status, 'review');
  assert.deepEqual(free.reviewReasons[0].parseCodes, ['free-form']);
  assert.equal(free.requestId, null);
  assert.ok(toKnownMessage(free));
  // 검토 항목도 같은 요청번호면 재전송 경고를 받는다.
  const [again] = classifyReceivedMessages([msg('k5', truncated)], [toKnownMessage(cut)], NONE);
  assert.equal(again.status, 'review');
  assert.equal(again.warnings[0].code, 'resend');
});

test('invalid identities are reported, order is kept and inputs are not mutated', () => {
  const body = v1('REQ-1');
  const incoming = [msg('', body), { ...msg('k1', body), sourceId: '  ' }, msg('k2', body), { sourceId: 'db-A', messageKey: 'k3', title: TITLE, body: null }];
  const known = [{ sourceId: 'db-A', messageKey: 'k0', requestId: null, checksum: null }];
  const snapshot = JSON.stringify([incoming, known]);
  const results = classifyReceivedMessages(incoming, known, NONE);
  assert.deepEqual(results.map((r) => r.status), ['invalid', 'invalid', 'new', 'invalid']);
  assert.deepEqual(results.filter((r) => r.status === 'invalid').map((r) => r.index), [0, 1, 3]);
  assert.equal(JSON.stringify([incoming, known]), snapshot);
  assert.deepEqual(classifyReceivedMessages([], known, NONE), []);
});
