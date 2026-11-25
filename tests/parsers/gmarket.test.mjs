// 모든 입력은 합성 데이터이다. 실제 G마켓 장바구니 원본으로 검증하지 않았다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectShop } from '../../src/parsers/detectShop.ts';
import { gmarketParser } from '../../src/parsers/gmarket.ts';
import { normalizeInput } from '../../src/parsers/normalize.ts';

const context = { importBatchId: 'b1', importedAt: '2026-01-01T00:00:00.000Z' };
const parse = (raw) => gmarketParser.parse(normalizeInput(raw), context);
const codes = (warnings) => warnings.map((w) => w.code);

const CLEAN = [
  '[예스문구 이동](https://minishop.gmarket.co.kr/yes)',
  '상품명 [A4 복사용지 80g](https://item.gmarket.co.kr/Item?goodscode=111111)',
  '옵션선택 정보 규격: A4 / 포장: 5권',
  '상품수량 2개',
  '20,000원 18,000원',
  '배송비 무료',
  '상품명 [네임펜 12색](https://item.gmarket.co.kr/Item?goodscode=222222)',
  '옵션선택 정보 색상: 검정',
  '상품수량 1개',
  '3,000원',
  '배송비 3,000원',
  '업체 소계 상품금액 21,000원 배송비 3,000원 결제예정금액 24,000원',
].join('\n');

test('parses seller, option, quantity and one/two displayed amounts', () => {
  const result = parse(CLEAN);
  assert.equal(detectShop(normalizeInput(CLEAN)).shop, 'gmarket');
  assert.equal(result.items.length, 2);
  const [paper, pen] = result.items;
  assert.equal(paper.seller, '예스문구');
  assert.equal(paper.productName, 'A4 복사용지 80g');
  assert.equal(paper.productId, '111111');
  assert.equal(paper.option, '규격: A4 / 포장: 5권');
  assert.equal(paper.quantity, 2);
  assert.equal(paper.unit, '개');
  // 두 번 표시된 금액은 할인 전·후 후보이다.
  assert.equal(paper.displayedOriginalAmount, 20000);
  assert.equal(paper.displayedPayableAmount, 18000);
  assert.equal(paper.discountAmount, 2000);
  assert.equal(paper.discountedUnitPrice, 9000);
  assert.equal(paper.priceSource, 'line-total');
  // 한 번 표시된 금액은 현재 표시 금액이다.
  assert.equal(pen.displayedOriginalAmount, null);
  assert.equal(pen.displayedPayableAmount, 3000);
  assert.equal(pen.discountAmount, null);
  assert.equal(pen.shippingType, 'paid');
  assert.equal(paper.shippingType, 'free');
  assert.equal(paper.selected, true);
  assert.equal(paper.shippingFeeConfirmed, false);
});

test('clean cart produces no warnings and verifies prices against the seller subtotal', () => {
  const result = parse(CLEAN);
  assert.deepEqual(result.warnings, []);
  assert.ok(result.items.every((item) => item.warnings.length === 0 && item.priceVerified));
  assert.equal(result.sellerSubtotals.length, 1);
  assert.deepEqual(
    { ...result.sellerSubtotals[0], evidence: undefined },
    {
      seller: '예스문구', itemIds: result.items.map((i) => i.id), merchandise: 21000, discount: null,
      shipping: 3000, payable: 24000, selectionScope: 'all', evidence: undefined,
    },
  );
  // 개별 배송비는 해당 행만의 그룹이고 무료 행은 그룹이 없다.
  assert.equal(result.items[0].shippingGroupId, null);
  assert.equal(result.shippingGroups.length, 1);
  assert.deepEqual(result.shippingGroups[0].itemIds, [result.items[1].id]);
});

test('evidence points to original text even with CRLF input', () => {
  const raw = CLEAN.replace(/\n/g, '\r\n');
  const item = parse(raw).items[0];
  const name = item.sourceEvidence.find((e) => e.kind === 'product-name');
  assert.ok(raw.slice(name.start, name.end).includes('A4 복사용지 80g'));
});

test('excludes the recommendation area and resumes at the next seller', () => {
  const raw = [
    '[가나다상사 이동]',
    '상품명 볼펜 3색',
    '상품수량 1개',
    '1,200원',
    '추천 상품',
    '상품명 광고성 추천 상품',
    '상품수량 1개',
    '9,900원',
    '[라마바상회 이동]',
    '상품명 가위',
    '상품수량 1개',
    '2,000원',
  ].join('\n');
  const result = parse(raw);
  assert.deepEqual(result.items.map((i) => [i.seller, i.productName]), [
    ['가나다상사', '볼펜 3색'], ['라마바상회', '가위'],
  ]);
});

test('bundle shipping links only bundled rows into one group', () => {
  const raw = [
    '가나다상사 이동',
    '상품명 볼펜',
    '옵션선택 정보',
    '흑색',
    '상품수량 3개',
    '2,400원',
    '묶음배송 2,500원',
    '상품명 가위',
    '상품수량 2개',
    '5,001원',
    '묶음배송 2,500원',
    '상품명 풀',
    '상품수량 1개',
    '1,000원',
    '배송비 3,000원 (30,000원 이상 무료)',
    '업체 소계 상품금액 99,999원 배송비 5,500원 결제예정금액 105,499원',
  ].join('\n');
  const result = parse(raw);
  const [pen, scissors, glue] = result.items;
  assert.equal(pen.option, '흑색');
  assert.equal(pen.discountedUnitPrice, 800);
  assert.equal(pen.shippingType, 'bundle');
  assert.equal(pen.shippingGroupId, scissors.shippingGroupId);
  assert.notEqual(glue.shippingGroupId, pen.shippingGroupId);
  assert.equal(glue.shippingType, 'conditional');
  assert.equal(glue.freeShippingThreshold, 30000);
  assert.equal(glue.displayedShippingFee, 3000);
  const bundle = result.shippingGroups.find((g) => g.id === pen.shippingGroupId);
  assert.deepEqual(bundle.itemIds, [pen.id, scissors.id]);
  assert.equal(bundle.displayedFee, 2500);
  // 소계 불일치는 경고만 남기고 품목을 유지한다. 배송비는 묶음 1회 + 개별로 5,500원이어서 일치한다.
  assert.equal(result.items.length, 3);
  assert.deepEqual(codes(result.warnings), ['subtotal']);
  assert.ok(result.items.every((i) => !i.priceVerified));
  // 나누어떨어지지 않는 금액은 총액을 보존하고 단가는 비운다.
  assert.equal(scissors.displayedPayableAmount, 5001);
  assert.equal(scissors.discountedUnitPrice, null);
  assert.deepEqual(codes(scissors.warnings), ['price']);
});

test('seller subtotal of 0 won keeps the items and warns', () => {
  const raw = [
    '[영점상사 이동]',
    '상품명 스테이플러',
    '상품수량 1개',
    '5,000원',
    '배송비 무료',
    '업체 소계 상품금액 0원 배송비 0원 결제예정금액 0원',
  ].join('\n');
  const result = parse(raw);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].displayedPayableAmount, 5000);
  assert.deepEqual(codes(result.warnings), ['subtotal']);
  assert.match(result.warnings[0].message, /0원/);
});

test('detects a subset selection when the subtotal equals some of the rows', () => {
  const raw = [
    '[부분상사 이동]',
    '상품명 가',
    '상품수량 1개',
    '1,000원',
    '상품명 나',
    '상품수량 1개',
    '2,000원',
    '상품명 다',
    '상품수량 1개',
    '4,000원',
    '업체 소계 상품금액 5,000원 배송비 0원 결제예정금액 5,000원',
  ].join('\n');
  const result = parse(raw);
  assert.equal(result.sellerSubtotals[0].selectionScope, 'subset');
  assert.equal(result.items.length, 3);
});

test('keeps rows with missing quantity or price as null with warnings', () => {
  const result = parse('[불완전상사 이동]\n상품명 이름만 있는 상품');
  assert.equal(result.items.length, 1);
  const [item] = result.items;
  assert.equal(item.quantity, null);
  assert.equal(item.displayedPayableAmount, null);
  assert.deepEqual(codes(item.warnings).sort(), ['price', 'price', 'quantity']);
  assert.equal(item.priceVerified, false);
});

test('rows before any seller link are kept with a boundary warning', () => {
  const result = parse('상품명 주인 없는 상품\n상품수량 1개\n1,000원');
  assert.equal(result.items[0].seller, null);
  assert.ok(codes(result.items[0].warnings).includes('boundary'));
});

test('returns a boundary warning and no items for unrelated text', () => {
  const result = parse('아무 내용이나 붙여넣었습니다.');
  assert.deepEqual(result.items, []);
  assert.deepEqual(codes(result.warnings), ['boundary']);
});

// 옵션 값이 이동으로 끝나도 업체 줄로 오인하지 않아야 한다. (자체 검토 높음 1)
test('reads a next-line option value that ends with 이동 as the option', () => {
  const result = parse('[예스 이동]\n상품명\n바퀴 의자\n옵션선택 정보\n색상: 이동\n상품수량 1개\n1,000원');
  assert.equal(result.items.length, 1);
  const [chair] = result.items;
  assert.equal(chair.seller, '예스');
  assert.equal(chair.productName, '바퀴 의자');
  assert.equal(chair.option, '색상: 이동');
  assert.equal(chair.quantity, 1);
  assert.equal(chair.displayedPayableAmount, 1000);
});

test('an empty option label does not swallow the quantity line, and a nameless row is reported', () => {
  const result = parse('[예스 이동]\n상품명 가\n옵션선택 정보\n상품수량 2개\n2,000원\n상품명\n상품명 나\n상품수량 1개\n500원');
  assert.deepEqual(result.items.map((i) => [i.productName, i.option, i.quantity]), [
    ['가', null, 2], ['나', null, 1],
  ]);
  assert.deepEqual(codes(result.warnings), ['boundary']);
});

// 조건부·묶음 배송비를 과도하게 확정하지 않는다. (자체 검토 중간 2·3)
const twoRows = (shipLine, subtotalShipping) => [
  '[예스 이동]',
  '상품명 가', '상품수량 1개', '20,000원', shipLine,
  '상품명 나', '상품수량 1개', '20,000원', shipLine,
  `업체 소계 상품금액 40,000원 배송비 ${subtotalShipping}원 결제예정금액 ${40000 + subtotalShipping}원`,
].join('\n');

test('a bundle fee with a free-shipping threshold is displayed but not confirmed as expected', () => {
  for (const subtotalShipping of [0, 3000]) {
    const result = parse(twoRows('묶음배송 3,000원 (30,000원 이상 무료)', subtotalShipping));
    const [group] = result.shippingGroups;
    assert.equal(result.shippingGroups.length, 1);
    assert.equal(group.displayedFee, 3000);
    assert.equal(group.freeShippingThreshold, 30000);
    assert.equal(group.expectedFee, null);
    assert.deepEqual(result.warnings, []);
  }
  // 면제되거나 전액 부과되는 값이 아니면 여전히 경고한다.
  const mismatch = parse(twoRows('묶음배송 3,000원 (30,000원 이상 무료)', 5000));
  assert.deepEqual(codes(mismatch.warnings), ['shipping']);
});

test('per-row conditional fees do not trigger a false shipping mismatch', () => {
  const result = parse(twoRows('배송비 3,000원 (30,000원 이상 무료)', 0));
  assert.equal(result.shippingGroups.length, 2);
  assert.ok(result.shippingGroups.every((g) => g.expectedFee === null));
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(codes(parse(twoRows('배송비 3,000원 (30,000원 이상 무료)', 4000)).warnings), ['shipping']);
});

test('a fixed bundle fee without a threshold is still verified', () => {
  const ok = parse(twoRows('묶음배송 3,000원', 3000));
  assert.equal(ok.shippingGroups[0].expectedFee, 3000);
  assert.deepEqual(ok.warnings, []);
  assert.deepEqual(codes(parse(twoRows('묶음배송 3,000원', 0)).warnings), ['shipping']);
});

test('a bundle mark on only some rows warns without linking the other rows', () => {
  const raw = [
    '[예스 이동]',
    '상품명 가', '상품수량 1개', '1,000원',
    '상품명 나', '상품수량 1개', '2,000원', '묶음배송 3,000원',
  ].join('\n');
  const result = parse(raw);
  const [first, second] = result.items;
  assert.equal(first.shippingGroupId, null);
  assert.equal(first.shippingType, 'unknown');
  assert.deepEqual(result.shippingGroups[0].itemIds, [second.id]);
  assert.deepEqual(codes(result.warnings), ['shipping']);
  assert.deepEqual(codes(first.warnings), ['shipping']);
  assert.deepEqual(codes(second.warnings), []);
});

// 소계 상품금액이 할인 전 합계와 같은 경우 현재 금액을 검증됨으로 표시하지 않는다. (자체 검토 중간 5)
const discountedRow = (subtotal) => [
  '[예스 이동]', '상품명 가', '상품수량 1개', '10,000원 9,000원', subtotal,
].join('\n');

test('does not verify a discounted amount when the subtotal only equals the pre-discount sum', () => {
  const result = parse(discountedRow('업체 소계 상품금액 10,000원 배송비 0원 결제예정금액 10,000원'));
  assert.equal(result.items[0].priceVerified, false);
  assert.deepEqual(codes(result.warnings), ['subtotal']);
  assert.match(result.warnings[0].message, /할인 전/);
});

test('verifies the discounted amount when the subtotal discount or payable confirms it', () => {
  for (const subtotal of [
    '업체 소계 상품금액 10,000원 할인금액 1,000원 배송비 0원 결제예정금액 9,000원',
    '업체 소계 상품금액 10,000원 배송비 0원 결제예정금액 9,000원',
  ]) {
    const result = parse(discountedRow(subtotal));
    assert.equal(result.items[0].priceVerified, true, subtotal);
    assert.deepEqual(result.warnings, [], subtotal);
  }
});

// 합성 입력. 개발 지시서에 확인된 장바구니 표기를 재현한다.
test('상품수량 다음 줄과 상품 금액 라벨에서 수량·할인 단가를 계산한다', () => {
  const result = gmarketParser.parse(normalizeInput([
    '판매점으로 이동', '상품명:', '합성 필통', '상품수량', '2',
    '상품 수 1 증가상품 수 1 감소', '상품 금액 :17,800원', '16,740원', '상품 삭제',
    '상품명: 합성 가위', '상품수량1', '상품 금액 :19,800원상품 삭제',
  ].join('\n')), { importBatchId: 'g-format', importedAt: '2026-01-01T00:00:00Z' });
  assert.deepEqual(result.items.map(i => [i.quantity, i.discountedUnitPrice, i.displayedOriginalAmount]),
    [[2, 8370, 17800], [1, 19800, null]]);
});

// 합성 입력. 실제 G마켓 장바구니 복사본(2026-11)의 줄 구조를 재현하고 이름·금액은 바꿨다.
// 업체는 'OO으로 이동', 품목은 '상품명:' 다음 줄, 업체 끝에 배송비 줄 하나와 'OO에서 담은 장바구니 상품 소계' 블록이 온다.
const REAL_LAYOUT = [
  '(주)합성오피스으로 이동', '',
  '상품이미지', '구매할 상품 상세 정보', '상품명:', '(합성) 명찰 고리집게 10개(팩)',
  '상품수량', '3', '상품 수 1 증가상품 수 1 감소', '쿠폰적용', '상품 금액 :4,500원상품 삭제', '',
  '상품이미지', '구매할 상품 상세 정보', '상품명:', '(합성) 목걸이 명찰케이스 50개입',
  '상품수량', '1', '상품 수 1 증가상품 수 1 감소', '쿠폰적용', '상품 금액 :8,500원상품 삭제',
  '배송비100,000원 이상 구매 시 무료3,000원',
  '(주)합성오피스에서 담은 장바구니 상품 소계',
  '상품금액', '13,000원빼기', '할인금액', '0원더하기', '배송비', '3,000원계산값은', '주문금액', '16,000원',
  '합성셀러으로 이동', '',
  '상품이미지', '구매할 상품 상세 정보', '상품명:', '합성 USB 메모리 64GB',
  '상품수량', '1', '상품 수 1 증가상품 수 1 감소', '쿠폰적용', '상품 금액 :18,000원상품 삭제',
  '배송비3,000원',
  '합성셀러에서 담은 장바구니 상품 소계',
  '상품금액', '18,000원빼기', '할인금액', '0원더하기', '배송비', '3,000원계산값은', '주문금액', '21,000원',
  '합성OA몰으로 이동', '',
  '상품이미지', '구매할 상품 상세 정보', '상품명:', '합성 라벨프린터',
  '옵션선택 정보', '색상선택합성(에스프레소)',
  '상품수량', '1', '상품 수 1 증가상품 수 1 감소', '쿠폰적용', '상품 금액 :49,500원상품 삭제',
  '합성OA몰에서 담은 장바구니 상품 소계',
  '상품금액', '49,500원빼기', '할인금액', '0원더하기', '배송비', '무료배송계산값은', '주문금액', '49,500원',
].join('\n');

test('reads the seller-block layout of a real G마켓 cart copy', () => {
  const detection = detectShop(normalizeInput(REAL_LAYOUT));
  assert.deepEqual([detection.status, detection.shop], ['detected', 'gmarket']);
  const result = gmarketParser.parse(normalizeInput(REAL_LAYOUT), { importBatchId: 'g-real', importedAt: '2026-01-01T00:00:00Z' });
  assert.deepEqual(result.items.map((i) => [i.seller, i.productName, i.option, i.quantity, i.calculatedAmount]), [
    ['(주)합성오피스', '(합성) 명찰 고리집게 10개(팩)', null, 3, 4500],
    ['(주)합성오피스', '(합성) 목걸이 명찰케이스 50개입', null, 1, 8500],
    ['합성셀러', '합성 USB 메모리 64GB', null, 1, 18000],
    ['합성OA몰', '합성 라벨프린터', '색상선택합성(에스프레소)', 1, 49500],
  ]);
  // 업체 끝의 배송비 줄은 그 업체의 앞 품목들에 한 번만 적용되는 묶음이다.
  const [a, b, usb, label] = result.items;
  assert.equal(a.shippingGroupId, b.shippingGroupId);
  assert.notEqual(a.shippingGroupId, null);
  const office = result.shippingGroups.find((g) => g.id === a.shippingGroupId);
  assert.deepEqual([office.itemIds.length, office.displayedFee, office.freeShippingThreshold], [2, 3000, 100000]);
  assert.equal(result.shippingGroups.find((g) => g.id === usb.shippingGroupId).expectedFee, 3000);
  assert.equal(label.shippingGroupId, null);
  // 소계 블록을 읽어 업체별로 대조한다.
  assert.deepEqual(result.sellerSubtotals.map((s) => [s.seller, s.merchandise, s.shipping, s.payable, s.selectionScope]), [
    ['(주)합성오피스', 13000, 3000, 16000, 'all'],
    ['합성셀러', 18000, 3000, 21000, 'all'],
    ['합성OA몰', 49500, 0, 49500, 'all'],
  ]);
  assert.deepEqual(result.warnings, []);
});

test('a real-layout subtotal covering only some rows is reported as a possible partial selection', () => {
  const partial = REAL_LAYOUT.replace('13,000원빼기', '4,500원빼기').replace('16,000원', '7,500원');
  const result = gmarketParser.parse(normalizeInput(partial), { importBatchId: 'g-real', importedAt: '2026-01-01T00:00:00Z' });
  assert.equal(result.items.length, 4);
  assert.equal(result.sellerSubtotals[0].selectionScope, 'subset');
  assert.ok(result.warnings.some((w) => w.code === 'subtotal' && /맞는 상품 \d+개만 선택/.test(w.message)));
  // 4,500원과 맞는 행만 선택하고 같은 업체의 나머지 행은 남긴 채 해제한다.
  const chosen = result.items.filter((i) => result.sellerSubtotals[0].itemIds.includes(i.id) && i.selected);
  assert.deepEqual(chosen.map((i) => i.calculatedAmount), [4500]);
});

// 2026-11-25 사용자 확인: 장바구니에서 체크를 해제하면 상품금액·할인금액·배송비·주문금액이 0으로 표시된다.
test('a seller block with all four amounts 0 is treated as unchecked in the cart', () => {
  const block = (...amounts) => ['상품금액', amounts[0], '할인금액', '0원더하기', '배송비', amounts[1], '주문금액', amounts[2]].join('\n');
  const checked = block('18,000원빼기', '3,000원계산값은', '21,000원');
  assert.ok(REAL_LAYOUT.includes(checked));
  const unchecked = REAL_LAYOUT.replace(checked, block('0원빼기', '0원계산값은', '0원'));
  const result = gmarketParser.parse(normalizeInput(unchecked), { importBatchId: 'g-zero', importedAt: '2026-01-01T00:00:00Z' });
  assert.deepEqual(result.items.map((i) => [i.seller, i.selected]),
    [['(주)합성오피스', true], ['(주)합성오피스', true], ['합성셀러', false], ['합성OA몰', true]]);
  assert.deepEqual(result.warnings.map((w) => w.code), ['subtotal']);
  assert.match(result.warnings[0].message, /합성셀러.*선택을 해제/);
});

// 합성 입력. 품목에 배송 줄이 없고 업체 소계에만 배송비가 있는 실제 복사본 형태.
const subtotalOnly = (shippingValue, merchandise = '49,500원빼기', payable = '49,500원') => [
  '합성OA몰으로 이동', '상품명:', '합성 라벨프린터', '상품수량', '1', '상품 금액 :49,500원상품 삭제',
  '상품명:', '합성 라벨테이프', '상품수량', '1', '상품 금액 :0원상품 삭제',
  '합성OA몰에서 담은 장바구니 상품 소계',
  '상품금액', merchandise, '할인금액', '0원더하기', '배송비', shippingValue, '주문금액', payable,
].join('\n');
const realContext = { importBatchId: 'g-sub', importedAt: '2026-01-01T00:00:00Z' };

test('seller subtotal free shipping marks rows without a shipping line as free, unconfirmed', () => {
  const result = gmarketParser.parse(normalizeInput(subtotalOnly('무료배송계산값은')), realContext);
  assert.deepEqual(result.items.map((i) => [i.shippingType, i.displayedShippingFee, i.shippingGroupId, i.shippingFeeConfirmed]),
    [['free', 0, null, false], ['free', 0, null, false]]);
  assert.deepEqual(result.shippingGroups, []);
});

test('a paid seller subtotal fee becomes one displayed bundle group for rows without a shipping line', () => {
  const result = gmarketParser.parse(normalizeInput(subtotalOnly('3,000원계산값은', '49,500원빼기', '52,500원')), realContext);
  assert.equal(result.shippingGroups.length, 1);
  const [group] = result.shippingGroups;
  assert.deepEqual([group.itemIds.length, group.displayedFee, group.confirmedFee], [2, 3000, null]);
  assert.ok(result.items.every((i) => i.shippingGroupId === group.id && i.shippingFeeConfirmed === false));
  assert.ok(!result.warnings.some((w) => w.code === 'shipping'));
});

test('subtotal shipping is not spread when the subtotal covers only some rows', () => {
  const result = gmarketParser.parse(normalizeInput(subtotalOnly('3,000원계산값은', '0원빼기', '3,000원')), realContext);
  assert.ok(result.items.every((i) => i.shippingType === 'unknown' && i.shippingGroupId === null));
});
