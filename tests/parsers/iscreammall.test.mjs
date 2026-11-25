// 합성 자료이며 실제 장바구니 원본으로 검증하지 않았다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInput } from '../../src/parsers/normalize.ts';
import { iscreammallParser } from '../../src/parsers/iscreammall.ts';
const parse = (s) => iscreammallParser.parse(normalizeInput(s), { importBatchId: 'b', importedAt: '2026-01-01' });
test('같은 상세 URL의 옵션별 상품과 업체 소계를 보존한다', () => {
  const result = parse(['판매업체: 문구상사', '[색연필](https://www.iscreammall.co.kr/goods/view/123)', '색연필', '옵션: 빨강 / 2개', '상품금액 6,000원', '[색연필](https://www.iscreammall.co.kr/goods/view/123)', '옵션: 파랑 / 1개', '상품금액 3,000원', '업체 합계 상품금액 9,000원 배송비 3,000원 결제예상금액 12,000원'].join('\n'));
  assert.deepEqual(result.items.map(i => [i.productName, i.option, i.quantity]), [['색연필', '빨강', 2], ['색연필', '파랑', 1]]);
  assert.equal(result.sellerSubtotals[0].payable, 12000);
  assert.equal(result.items[0].discountedUnitPrice, 3000);
});
test('상세 링크가 아닌 링크를 상품으로 취급하지 않는다', () => {
  assert.equal(parse('[회사](https://www.iscreammall.co.kr/notice)').items.length, 0);
});
test('소계가 불일치해도 품목을 유지하고 원문 근거를 남긴다', () => {
  const raw = '판매업체: 합성\r\n[연필](https://www.iscreammall.co.kr/goods/view/1)\r\n옵션: 기본 / 2개\r\n상품금액 2,000원\r\n업체 합계 상품금액 2,000원 배송비 1,000원 결제예상금액 9,000원';
  const result = parse(raw);
  assert.equal(result.items.length, 1);
  assert.ok(result.warnings.some(w => w.code === 'subtotal'));
  const evidence = result.items[0].sourceEvidence[0];
  assert.match(raw.slice(evidence.start, evidence.end), /^\[연필\]/);
});

// 합성 입력. 실제 아이스크림몰 장바구니 복사본(2026-11)의 줄 구조를 재현하고 이름·금액은 바꿨다.
// 업체명 → '5만원 이상 무료배송' → 상품명 → 제조사 → 상품명 → '옵션 / N개' → 금액 → … → '총 상품 금액 … + 배송비 … = 총 결제 예상금액 …'.
const REAL_ISCREAM = [
  '주식회사 합성에듀', '', '50,000원 이상 무료배송', '', '',
  '합성 서예 키트(4학년 미술 연계)', '합성제조', '', '합성 서예 키트(4학년 미술 연계)', '',
  '단일상품 / 22개', '61,600원', '', '합배송 상품', '', '담은 일시: 2026-11-23 14:43', '',
  '옵션/수량 변경', '바로 구매', '닫기',
  '총 상품 금액 61,600원 + 배송비 0원 = 총 결제 예상금액 61,600원', '',
  '(주) 합성오피스', '', '50,000원 이상 무료배송', '', '',
  '합성 화이트보드 지우개', '합성문교', '', '합성 화이트보드 지우개', '',
  '쓱싹 지우개 23x4.2cm / 1개', '2,200원', '', '담은 일시: 2026-10-06 18:25', '',
  '합성 보드마커 세트', '합성문교', '', '합성 보드마커 세트', '',
  '단일상품 / 2개', '4,000원', '', '담은 일시: 2026-10-06 18:26', '',
  '옵션/수량 변경', '바로 구매', '닫기',
  '총 상품 금액 6,200원 + 배송비 3,000원 = 총 결제 예상금액 9,200원',
].join('\n');

test('reads the real 아이스크림몰 cart layout with seller blocks and block totals', async () => {
  const { detectShop } = await import('../../src/parsers/detectShop.ts');
  const detection = detectShop(normalizeInput(REAL_ISCREAM));
  assert.deepEqual([detection.status, detection.shop], ['detected', 'iscreammall']);
  const result = parse(REAL_ISCREAM);
  assert.deepEqual(result.items.map(i => [i.seller, i.productName, i.option, i.quantity, i.discountedUnitPrice, i.calculatedAmount]), [
    ['주식회사 합성에듀', '합성 서예 키트(4학년 미술 연계)', null, 22, 2800, 61600],
    ['(주) 합성오피스', '합성 화이트보드 지우개', '쓱싹 지우개 23x4.2cm', 1, 2200, 2200],
    ['(주) 합성오피스', '합성 보드마커 세트', null, 2, 2000, 4000],
  ]);
  assert.deepEqual(result.sellerSubtotals.map(s => [s.seller, s.merchandise, s.shipping, s.payable, s.selectionScope]), [
    ['주식회사 합성에듀', 61600, 0, 61600, 'all'],
    ['(주) 합성오피스', 6200, 3000, 9200, 'all'],
  ]);
  // 무료 조건과 블록 배송비를 배송 그룹으로 남긴다. 두 품목 블록은 묶음 하나다.
  const [kit, eraser, marker] = result.items;
  const groupOf = (i) => result.shippingGroups.find(g => g.id === i.shippingGroupId);
  assert.deepEqual([groupOf(kit).freeShippingThreshold, groupOf(kit).displayedFee], [50000, null]);
  assert.equal(eraser.shippingGroupId, marker.shippingGroupId);
  assert.deepEqual([groupOf(eraser).itemIds.length, groupOf(eraser).displayedFee, groupOf(eraser).freeShippingThreshold], [2, 3000, 50000]);
  assert.ok(result.items.every(i => i.priceVerified));
  assert.deepEqual(result.warnings, []);
});

// 2026-11-25 사용자 확인: 체크를 해제하면 업체 합계가 0원이다. 그 0원 배송비는 무료배송이 아니다.
const uncheckedBlock = REAL_ISCREAM.replace('총 상품 금액 6,200원 + 배송비 3,000원 = 총 결제 예상금액 9,200원',
  '총 상품 금액 0원 + 배송비 0원 = 총 결제 예상금액 0원');

test('합계가 0원인 업체는 선택을 해제하고 0원 배송비를 무료로 읽지 않는다', () => {
  assert.notEqual(uncheckedBlock, REAL_ISCREAM);
  for (const [raw, shipping] of [
    [uncheckedBlock, ['conditional', null]],
    [uncheckedBlock.replaceAll('50,000원 이상 무료배송', ''), ['unknown', null]],
  ]) {
    const result = parse(raw);
    const rows = result.items.filter((i) => i.seller === '(주) 합성오피스');
    assert.deepEqual(rows.map((i) => i.selected), [false, false]);
    assert.deepEqual(rows.map((i) => [i.shippingType, i.displayedShippingFee]), [shipping, shipping]);
  }
});
