// 모든 입력은 합성 데이터이다. 실제 쿨메신저 송수신 메시지로 검증하지 않았다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPurchaseMessage, parsePurchaseMessage } from '../../src/messenger/index.ts';

function item(id, overrides = {}) {
  return {
    id, importBatchId: 'b', shop: 'gmarket', seller: '예스문구', productId: id, productName: `합성 상품 ${id}`,
    option: null, productUrl: null, quantity: 2, unit: '개', selected: true,
    originalUnitPrice: null, discountedUnitPrice: 1000, displayedOriginalAmount: null,
    displayedPayableAmount: 2000, discountAmount: null, calculatedAmount: 2000, priceSource: 'line-total',
    priceVerified: true, shippingGroupId: null, displayedShippingFee: null, shippingType: 'unknown',
    freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: 'b-a', budgetName: '학교운영비',
    purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't', warnings: [], sourceEvidence: [],
    userVerified: false,
    ...overrides,
  };
}
function group(id, overrides = {}) {
  return {
    id, shop: 'gmarket', seller: '예스문구', itemIds: [], displayedFee: 3000, freeShippingThreshold: null,
    expectedFee: 3000, confirmedFee: null, confirmedAt: null, budgetId: null, ...overrides,
  };
}
const build = (overrides = {}) => {
  const result = buildPurchaseMessage({ purpose: '수업 준비물 구입', requestId: 'REQ-20261124-001', items: [], shippingGroups: [], ...overrides });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
};
const codes = (outcome) => outcome.reasons.map((r) => r.code);

const SAMPLE_ITEMS = [
  item('i1', { shippingGroupId: 'g1', productUrl: 'https://item.gmarket.co.kr/Item?goodscode=1', option: 'A4 / 5권' }),
  item('i2', { shippingGroupId: 'g1', priceVerified: false, calculatedAmount: 5000, discountedUnitPrice: 2500 }),
  item('i3', { budgetId: 'b-b', budgetName: '교육활동비', shop: 'yes24', seller: null, calculatedAmount: null, discountedUnitPrice: null, priceVerified: false, quantity: null, unit: null, shippingGroupId: 'g2' }),
  item('i4', { budgetId: null, budgetName: null, shop: 'elevenst', seller: '하늘상사', shippingType: 'free' }),
];
const SAMPLE_GROUPS = [
  group('g1', { confirmedFee: 3000, confirmedAt: '2026-11-24T00:00:00Z', budgetId: 'b-a' }),
  group('g2', { shop: 'yes24', seller: null, displayedFee: 2500 }),
];

test('build: header, budget sections, item fields and the end marker', () => {
  const { text } = build({ items: SAMPLE_ITEMS, shippingGroups: SAMPLE_GROUPS });
  const lines = text.split('\n');
  assert.equal(lines[0], '(품의) 수업 준비물 구입');
  assert.ok(lines.includes('품의톡 형식: V1'));
  assert.ok(lines.includes('요청번호: REQ-20261124-001'));
  assert.ok(lines.includes('[예산] 학교운영비'));
  assert.ok(lines.includes('[예산] 교육활동비'));
  assert.ok(lines.includes('[예산 미지정]'));
  assert.match(text, /1\. 상품명: 합성 상품 i1\n\s+쇼핑몰: G마켓\n\s+판매업체: 예스문구\n\s+옵션: A4 \/ 5권/);
  assert.match(text, /수량: 2개/);
  assert.match(text, /단가: 1,000원\n\s+상품금액: 2,000원\n\s+배송: 그룹 G1/);
  assert.match(text, /상품금액: 5,000원 \(확인 전\)/);
  assert.match(text, /수량: 미확인\n\s+단가: 미확인\n\s+상품금액: 미확인/);
  assert.match(text, /URL: https:\/\/item\.gmarket\.co\.kr\/Item\?goodscode=1/);
  assert.match(lines.at(-1), /^\[끝\] 품목 4개 · 확인값 [0-9a-f]{8}$/);
});

test('build: confirmed, unconfirmed and unknown amounts are kept apart in totals', () => {
  const { message } = build({ items: SAMPLE_ITEMS, shippingGroups: SAMPLE_GROUPS });
  assert.deepEqual(message.totals, {
    confirmed: 4000, unconfirmed: 5000, unconfirmedCount: 1, unknownCount: 1,
    shippingConfirmed: 3000, shippingConfirmedGroups: 1, shippingUnconfirmedGroups: 1,
    shippingUnconfirmedItems: 1,
    confirmedTotal: 7000, totalWithUnconfirmed: 12000,
  });
  const [schoolBudget, eduBudget, unassigned] = message.budgets;
  assert.deepEqual(schoolBudget.subtotal, { confirmed: 2000, unconfirmed: 5000, unconfirmedCount: 1, unknownCount: 0, shippingConfirmed: 3000 });
  assert.deepEqual(eduBudget.subtotal, { confirmed: 0, unconfirmed: 0, unconfirmedCount: 0, unknownCount: 1, shippingConfirmed: 0 });
  assert.equal(unassigned.budgetName, null);
  assert.deepEqual(message.budgets.flatMap((b) => b.items.map((i) => i.number)), [1, 2, 3, 4]);
});

test('build: shipping counts only explicitly confirmed groups, once per group', () => {
  const { message, text } = build({ items: SAMPLE_ITEMS, shippingGroups: SAMPLE_GROUPS });
  assert.deepEqual(message.shippingGroups.map((g) => [g.label, g.fee, g.budgetName, g.itemNumbers]), [
    ['G1', { value: 3000, status: 'confirmed' }, '학교운영비', [1, 2]],
    ['G2', { value: 2500, status: 'unconfirmed' }, null, [3]],
  ]);
  assert.match(text, /G1\. 판매업체: 예스문구\n\s+배송비: 3,000원\n\s+부담 예산: 학교운영비\n\s+품목: 1, 2/);
  assert.match(text, /G2\. 판매업체: 미확인\n\s+배송비: 2,500원 \(확인 전\)\n\s+부담 예산: 미지정\n\s+품목: 3/);
  // 그룹이 없는 행의 무료 표시는 확인 전이며 합계에 넣지 않는다.
  assert.deepEqual(message.budgets[2].items[0].shipping, { kind: 'item', fee: { value: 0, status: 'unconfirmed' } });
  const unreferenced = build({ items: [item('i9')], shippingGroups: [group('g9', { confirmedFee: 9000 })] });
  assert.equal(unreferenced.message.totals.shippingConfirmed, 0);
  assert.deepEqual(unreferenced.message.shippingGroups, []);
  // 아이템 shippingFeeConfirmed가 있으면 그룹 없는 행 배송비는 확인으로 표시하되 합계에는 넣지 않는다.
  const itemConfirmed = build({ items: [item('i8', { shippingType: 'free', shippingFeeConfirmed: true })] });
  assert.deepEqual(itemConfirmed.message.budgets[0].items[0].shipping, { kind: 'item', fee: { value: 0, status: 'confirmed' } });
  assert.equal(itemConfirmed.message.totals.shippingConfirmed, 0);
});

test('round trip: generated messages parse back to the same data', () => {
  const built = build({ items: SAMPLE_ITEMS, shippingGroups: SAMPLE_GROUPS });
  const parsed = parsePurchaseMessage(built.text);
  assert.equal(parsed.status, 'parsed', JSON.stringify(parsed.reasons));
  assert.deepEqual(parsed.message, built.message);
  assert.equal(parsed.text, built.text);
});

test('round trip: special characters and newlines in names and options are lossless', () => {
  const tricky = [
    item('t1', {
      productName: '  연필\n2B "특가" \\ 세트 [끝] 품목 1개  ', option: '색상: 빨강\r\n1. 상품명: 가짜\t탭',
      seller: '[예산] 가짜업체 · G1.', productUrl: 'https://example.test/p?a=1&b=2#\\n',
    }),
    item('t2', { productName: '😀 이모지 ＆ 전각　공백', unit: '박스 (10입)', budgetName: '학교\n운영비', budgetId: 'b-x' }),
    item('t3', { productName: '\\n 문자 그대로', option: '', budgetName: '미지정', budgetId: 'b-y' }),
  ];
  const built = build({ purpose: '수업\n준비 \\ (품의) ', items: tricky });
  // 메시지 구조 줄은 어떤 값으로도 깨지지 않는다.
  assert.equal(built.text.split('\n')[0], '(품의) 수업\\n준비 \\\\ (품의)\\s');
  assert.equal(built.text.split('\n').filter((line) => line.startsWith('[끝]')).length, 1);
  const parsed = parsePurchaseMessage(built.text);
  assert.equal(parsed.status, 'parsed', JSON.stringify(parsed.reasons));
  assert.deepEqual(parsed.message, built.message);
  const [first] = parsed.message.budgets[0].items;
  assert.equal(first.productName, '  연필\n2B "특가" \\ 세트 [끝] 품목 1개  ');
  assert.equal(first.option, '색상: 빨강\r\n1. 상품명: 가짜\t탭');
  assert.equal(parsed.message.purpose, '수업\n준비 \\ (품의) ');
  // 빈 옵션은 옵션 없음(null)으로 다룬다.
  assert.equal(parsed.message.budgets.find((b) => b.budgetId === 'b-y').items[0].option, null);
});

test('round trip survives CRLF conversion, stripped indentation and trailing blank lines', () => {
  const built = build({ items: SAMPLE_ITEMS, shippingGroups: SAMPLE_GROUPS });
  const mangled = `${built.text.split('\n').map((line) => line.trimStart()).join('\r\n')}\r\n\r\n`;
  const parsed = parsePurchaseMessage(mangled);
  assert.equal(parsed.status, 'parsed', JSON.stringify(parsed.reasons));
  assert.deepEqual(parsed.message, built.message);
  assert.equal(parsed.text, mangled);
});

test('truncated messages go to review with the raw text and the items read so far', () => {
  const built = build({ items: SAMPLE_ITEMS, shippingGroups: SAMPLE_GROUPS });
  const lines = built.text.split('\n');
  for (const cut of [lines.length - 1, Math.floor(lines.length / 2), 6]) {
    const truncated = lines.slice(0, cut).join('\n');
    const parsed = parsePurchaseMessage(truncated);
    assert.equal(parsed.status, 'review', `cut ${cut}`);
    assert.ok(codes(parsed).includes('truncated'), `cut ${cut}`);
    assert.equal(parsed.text, truncated);
    assert.equal(parsed.purpose, '수업 준비물 구입');
  }
  const half = parsePurchaseMessage(lines.slice(0, Math.floor(lines.length / 2)).join('\n'));
  assert.ok(half.message.budgets.flatMap((b) => b.items).length >= 1);
  // 필드 중간에서 잘린 품목은 불완전 품목으로 알린다.
  const midItem = lines.findIndex((line) => line.trim().startsWith('단가:'));
  const cutItem = parsePurchaseMessage(lines.slice(0, midItem).join('\n'));
  assert.ok(codes(cutItem).includes('incomplete-item'));
});

test('free-form purchase messages go to review without losing any text', () => {
  for (const title of ['(품의) 연필 사 주세요', '[품의] 연필 사 주세요', '【 품의 】연필 사 주세요', '（품의）연필 사 주세요']) {
    const text = `${title}\n연필 10자루, 지우개 5개\n예산은 학교운영비로 부탁드립니다.`;
    const parsed = parsePurchaseMessage(text);
    assert.equal(parsed.status, 'review', title);
    assert.deepEqual(codes(parsed), ['free-form']);
    assert.equal(parsed.purpose, '연필 사 주세요');
    assert.equal(parsed.message, null);
    assert.equal(parsed.text, text);
    assert.deepEqual(parsed.unparsedLines, ['연필 10자루, 지우개 5개', '예산은 학교운영비로 부탁드립니다.']);
  }
});

test('messages without a purchase title are not purchase requests', () => {
  for (const text of ['', '회의 안내입니다.', '품의 관련 문의\n(품의) 아님']) {
    assert.deepEqual(parsePurchaseMessage(text), { status: 'not-purchase', text });
  }
});

test('edited values, unknown lines and inconsistent totals are flagged for review', () => {
  const built = build({ items: SAMPLE_ITEMS, shippingGroups: SAMPLE_GROUPS });
  const edited = built.text.replace('상품금액: 2,000원', '상품금액: 20,000원');
  const parsedEdit = parsePurchaseMessage(edited);
  assert.equal(parsedEdit.status, 'review');
  assert.ok(codes(parsedEdit).includes('checksum-mismatch'));
  assert.ok(codes(parsedEdit).includes('subtotal-mismatch') || codes(parsedEdit).includes('total-mismatch'));
  assert.equal(parsedEdit.message.budgets[0].items[0].amount.value, 20000);

  const extra = built.text.replace('요청번호: REQ-20261124-001', '요청번호: REQ-20261124-001\n빨리 부탁드려요!');
  const parsedExtra = parsePurchaseMessage(extra);
  assert.ok(codes(parsedExtra).includes('unrecognized-line'));
  assert.deepEqual(parsedExtra.unparsedLines, ['빨리 부탁드려요!']);

  const badValue = parsePurchaseMessage(built.text.replace('쇼핑몰: G마켓', '쇼핑몰: 합성미지원몰'));
  assert.ok(codes(badValue).includes('invalid-value'));
  assert.equal(badValue.message.budgets[0].items[0].shop, null);

  const countOff = parsePurchaseMessage(built.text.replace('[끝] 품목 4개', '[끝] 품목 5개'));
  assert.ok(codes(countOff).includes('count-mismatch'));
});

test('unsupported versions and missing request numbers go to review', () => {
  const built = build({ items: SAMPLE_ITEMS.slice(0, 1) });
  const v2 = parsePurchaseMessage(built.text.replace('품의톡 형식: V1', '품의톡 형식: V2'));
  assert.deepEqual([v2.status, codes(v2)[0]], ['review', 'unsupported-version']);
  assert.equal(v2.text, built.text.replace('품의톡 형식: V1', '품의톡 형식: V2'));
  const noId = parsePurchaseMessage(built.text.replace('요청번호: REQ-20261124-001\n', ''));
  assert.ok(codes(noId).includes('missing-request-id'));
});

test('build rejects invalid input with a code instead of producing a broken message', () => {
  const base = { purpose: 'x', requestId: 'REQ-1', items: [item('i1')], shippingGroups: [] };
  assert.equal(buildPurchaseMessage({ ...base, items: [] }).code, 'no-items');
  for (const requestId of ['', 'REQ 1', 'REQ\n1', 'a'.repeat(65)]) {
    assert.equal(buildPurchaseMessage({ ...base, requestId }).code, 'invalid-request-id', requestId);
  }
  assert.equal(buildPurchaseMessage({ ...base, formatVersion: 'V2' }).code, 'unsupported-version');
  assert.equal(buildPurchaseMessage({ ...base, items: [item('i1', { calculatedAmount: Number.MAX_SAFE_INTEGER }), item('i2')] }).code, 'amount-overflow');
  // 목적이 비어 있으면 기본 목적을 쓴다.
  assert.equal(buildPurchaseMessage({ ...base, purpose: '  ' }).text.split('\n')[0], '(품의) 물품 구입');
});

test('빌드 결과는 메시지 품목 번호 순서의 품목 id를 함께 돌려준다', () => {
  const row = (id, budgetId) => item(id, { budgetId, budgetName: budgetId });
  const result = buildPurchaseMessage({
    purpose: '합성', requestId: 'REQ-ids', shippingGroups: [],
    items: [row('a', '가'), row('b', '나'), row('c', '가'), row('d', null)],
  });
  assert.deepEqual(result.itemIds, ['a', 'c', 'b', 'd']);
  const numbered = result.message.budgets.flatMap((budget) => budget.items);
  assert.deepEqual(numbered.map((item) => [item.number, item.productName]), result.itemIds.map((id, i) => [i + 1, `합성 상품 ${id}`]));
});
