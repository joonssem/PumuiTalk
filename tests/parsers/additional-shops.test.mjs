// 모두 합성 데이터다. 실제 학교 장바구니는 Git 제외 원본으로 별도 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCart } from '../../src/parsers/index.ts';
import { buildPurchaseMessage, parsePurchaseMessage } from '../../src/messenger/index.ts';
import { createPurchaseDraftStore } from '../../src/storage/purchase-draft.ts';
import { buildItemTables } from '../../src/export/item-table.ts';
import { buildApprovalExportWorkbook } from '../../src/export/approval-data.ts';
import { evaluateExportSelection } from '../../src/domain/approval/review.ts';

const context = { importBatchId: 'synthetic-additional', importedAt: '2026-11-27' };
const analyze = raw => analyzeCart(raw, context);
const emartItem = (name, amount, quantity = 1, seller = '') => [
  '상품선택', name, seller, '계속 담아두기 상품 삭제', name,
  '판매가격', amount, '원', '현재수량', String(quantity), '주문수량빼기주문수량더하기',
].filter(Boolean).join('\n');
const kyoboItem = (name, unit = '9,000', total = '18,000', quantity = 2) => [
  `[국내도서] ${name}`, `[국내도서] ${name}`, `10% ${unit} 원 10,000원 (500P)`,
  `${total} 원`, String(quantity), '내일(토) 도착', '바로드림', '1시간 이후 수령 가능',
].join('\n');

test('이마트몰 판매가격은 총액이며 최고판매가·정상가격·바로구매 0원을 사용하지 않는다', () => {
  const raw = ['쓱 주간배송', '4만원 이상 무료배송', emartItem('합성 차', '9,600', 3).replace('판매가격', '최고판매가\n4,000\n원\n정상가격12,000 원\n판매가격'),
    '택배배송', emartItem('합성 도구', '30,000', 2, '합성업체'), '바로구매', '0원', '(배송비 3,000원)'].join('\n');
  const result = analyze(raw);
  assert.equal(result.shop, 'emart');
  const [a, b] = result.parsed.items;
  assert.deepEqual([a.productName, a.quantity, a.calculatedAmount, a.discountedUnitPrice], ['합성 차', 3, 9600, 3200]);
  assert.deepEqual([b.seller, b.quantity, b.calculatedAmount, b.discountedUnitPrice, b.displayedShippingFee], ['합성업체', 2, 30000, 15000, 3000]);
  assert.ok(result.parsed.items.every(item => !item.priceVerified && !item.shippingFeeConfirmed));
});

test('이마트몰 추천 영역을 제외하고 다음 택배배송 영역은 계속 읽는다', () => {
  const result = analyze(['쓱 주간배송', '4만원 이상 무료배송', emartItem('합성 선택품', '1,000'),
    '배송비를 절약해보세요', '배송비SAVE추천상품전체보기', emartItem('합성 추천품', '5,000'),
    '택배배송상품전체선택', '택배배송', emartItem('합성 택배품', '2,000')].join('\n'));
  assert.deepEqual(result.parsed.items.map(item => item.productName), ['합성 선택품', '합성 택배품']);
});

test('이마트몰 주간배송은 같은 배송 구역으로 묶되 무료 조건만으로 금액을 확정하지 않는다', () => {
  const result = analyze(['쓱 주간배송', '4만원 이상 무료배송', emartItem('합성 A', '25,000'), emartItem('합성 B', '20,000')].join('\n')).parsed;
  assert.equal(result.shippingGroups.length, 1);
  const [group] = result.shippingGroups;
  assert.equal(group.itemIds.length, 2);
  assert.equal(group.freeShippingThreshold, 40000);
  assert.equal(group.displayedFee, null);
  assert.equal(group.expectedFee, null);
  assert.equal(group.confirmedFee, null);
});

test('이마트몰 품절은 제외하고 배송 조건·옵션·누락을 보존한다', () => {
  const raw = ['쓱 주간배송', '4만원 이상 무료배송',
    '상품선택', '합성 품절차품절', '계속 담아두기 상품 삭제', '합성 품절차', '판매가격', '8,000', '원', '입고알림',
    '택배배송', emartItem('합성 라벨 A', '1,001', 2, '합성업체'), '바로구매',
    emartItem('합성 라벨 B', '2,000', 1, '합성업체'), '옵션 : 단일상품', '바로구매', '0원', '(20만원 이상 무료배송)',
    emartItem('합성 무료품', '3,000'), '바로구매', '0원', '(무료배송)',
    '상품선택', '합성 잘린 품목', '계속 담아두기 상품 삭제'].join('\n');
  const parsed = analyze(raw).parsed;
  assert.equal(parsed.items.length, 4);
  const [a, b, free, cut] = parsed.items;
  assert.ok(!parsed.items.some(item => /품절차/.test(item.productName)));
  assert.ok(parsed.warnings.some(w => /품절.*1개.*제외/.test(w.message)));
  assert.equal(a.calculatedAmount, 1001);
  assert.equal(a.discountedUnitPrice, null);
  assert.equal(a.shippingGroupId, null);
  assert.equal(a.displayedShippingFee, null);
  assert.equal(b.freeShippingThreshold, 200000);
  assert.equal(b.displayedShippingFee, null);
  assert.equal(b.option, '단일상품');
  assert.equal(free.displayedShippingFee, 0);
  assert.equal(free.shippingFeeConfirmed, false);
  assert.equal(cut.calculatedAmount, null);
  assert.ok(cut.warnings.some(w => w.code === 'price'));
  assert.ok(parsed.warnings.some(w => w.code === 'selection'));
});

test('교보문고 반복 제목을 합치고 판매단가×수량과 행 합계를 대조한다', () => {
  const result = analyze(kyoboItem('합성 도서'));
  assert.equal(result.shop, 'kyobo');
  assert.equal(result.parsed.items.length, 1);
  const [item] = result.parsed.items;
  assert.deepEqual([item.productName, item.quantity, item.discountedUnitPrice, item.calculatedAmount], ['합성 도서', 2, 9000, 18000]);
  assert.equal(item.priceVerified, false);
  assert.equal(item.originalUnitPrice, 10000);
  assert.equal(item.shippingFeeConfirmed, false);
  assert.equal(item.productUrl, null);
});

test('교보문고 품절을 제외해도 다음 정상 품목의 가격·수량을 바꾸지 않는다', () => {
  const raw = [kyoboItem('합성 불일치', '9,000', '19,000', 2),
    '[품절][국내도서] 합성 품절책', '[품절][국내도서] 합성 품절책',
    '[국내도서] 합성 잘린책', '[국내도서] 합성 잘린책'].join('\n');
  const parsed = analyze(raw).parsed;
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].calculatedAmount, 19000);
  assert.equal(parsed.items[0].discountedUnitPrice, 9000);
  assert.equal(parsed.items[0].priceVerified, false);
  assert.ok(parsed.items[0].warnings.some(w => w.code === 'price'));
  assert.equal(parsed.items[1].quantity, null);
  assert.equal(parsed.items[1].productName, '합성 잘린책');
  assert.equal(parsed.items[1].calculatedAmount, null);
  assert.ok(parsed.warnings.some(w => /품절.*1개.*제외/.test(w.message)));
});

test('교보문고 다른 판형·동일 제목도 가격 구간이 나뉘면 별도 품목으로 남긴다', () => {
  const raw = [kyoboItem('합성 동일 제목'), kyoboItem('합성 동일 제목').replaceAll('[국내도서]', '[서양도서]'),
    kyoboItem('합성 세 번째').replace('18,000 원', '할인쿠폰\n18,000 원')].join('\n');
  const parsed = analyze(raw).parsed;
  assert.equal(parsed.items.length, 3);
  assert.ok(parsed.items.every(item => item.calculatedAmount === 18000));
});

test('교보문고 복사 범위가 작으면 수동 선택하고 행 합계·단가 누락은 계산해 채우지 않는다', () => {
  const partial = ['[국내도서] 합성 부분책', '[국내도서] 합성 부분책', '10% 9,000 원 10,000원 (500P)'].join('\n');
  const result = analyzeCart(partial, context, 'kyobo');
  assert.equal(result.shop, 'kyobo');
  assert.equal(result.parsed.items[0].quantity, null);
  assert.equal(result.parsed.items[0].calculatedAmount, null);
  assert.equal(result.parsed.items[0].discountedUnitPrice, 9000);
  const totalOnly = analyzeCart('[국내도서] 합성 합계책\n18,000 원\n2', context, 'kyobo').parsed.items[0];
  assert.equal(totalOnly.calculatedAmount, 18000);
  assert.equal(totalOnly.discountedUnitPrice, null);
});

test('추가 쇼핑몰은 저장·메시지 왕복·품목내역·담당자 기본 출력까지 이름을 유지한다', () => {
  for (const raw of [kyoboItem('합성 책'), ['택배배송', emartItem('합성 물품', '2,000'), '(무료배송)'].join('\n')]) {
    const result = analyze(raw);
    assert.ok(result.parsed);
    const data = new Map();
    const store = createPurchaseDraftStore({ getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) });
    assert.equal(store.save({ items: result.parsed.items, purpose: '합성 목적', recentBudgets: [], favoriteBudgets: [], requestNumber: 'TEST-ADDED', shippingGroups: result.parsed.shippingGroups }).status, 'saved');
    const saved = store.load();
    assert.equal(saved.status, 'loaded');
    const built = buildPurchaseMessage({ purpose: saved.draft.purpose, requestId: saved.draft.requestNumber, items: saved.draft.items, shippingGroups: saved.draft.shippingGroups });
    assert.equal(built.ok, true);
    const received = parsePurchaseMessage(built.text);
    assert.equal(received.status, 'parsed');
    assert.equal(received.message.budgets[0].items[0].shop, result.shop);
    assert.equal(buildItemTables(received.message)[0].rows.length, 1);
    const versions = [{ versionId: 'v', requestId: 'TEST-ADDED', status: 'new', message: received.message, receivedAt: null }];
    const review = evaluateExportSelection(versions, [{ versionId: 'v', itemNumbers: [1] }], []);
    const output = buildApprovalExportWorkbook(review, versions);
    assert.equal(output.ok, true);
    assert.ok(output.workbook.sheets[0].rows[1].includes(result.shop === 'kyobo' ? '교보문고' : '이마트몰'));
  }
});

test('이마트몰과 교보문고 혼합은 차단하고 일반적인 문구만으로 오판하지 않는다', () => {
  assert.equal(analyze(['택배배송', emartItem('합성 물품', '2,000'), kyoboItem('합성 책')].join('\n')).detection.status, 'mixed');
  assert.equal(analyze('택배배송\n판매가격\n상품선택').shop, null);
});

test('품절만 복사하면 빈 목록이며 배송 그룹·상품금액이 남지 않는다', () => {
  for (const [shop, raw] of [
    ['emart', '쓱 주간배송\n4만원 이상 무료배송\n상품선택\n합성차품절\n계속 담아두기 상품 삭제\n판매가격\n1,000\n원\n입고알림'],
    ['kyobo', '[품절][국내도서] 합성 품절책\n[품절][국내도서] 합성 품절책\n바로드림'],
  ]) {
    const result = analyzeCart(raw, context, shop).parsed;
    assert.deepEqual(result.items, []);
    assert.deepEqual(result.shippingGroups, []);
    assert.ok(result.warnings.some(w => /품절.*1개.*제외/.test(w.message)));
  }
});

test('교보문고 중간 품절을 빼도 다음 정상 상품의 단가·정가·합계 대응이 유지된다', () => {
  const result = analyze([
    kyoboItem('합성 첫책'), '[품절][국내도서] 합성 품절책', '[품절][국내도서] 합성 품절책',
    kyoboItem('합성 다음책', '8,000', '24,000', 3),
  ].join('\n')).parsed;
  assert.deepEqual(result.items.map(item => [item.productName, item.discountedUnitPrice, item.calculatedAmount]),
    [['합성 첫책', 9000, 18000], ['합성 다음책', 8000, 24000]]);
});
