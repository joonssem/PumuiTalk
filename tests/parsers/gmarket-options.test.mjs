// 모든 입력은 합성이다. 2026-11-26에 받은 G마켓 복사본의 줄 구조만 본떴다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCart } from '../../src/parsers/index.ts';

const context = { importBatchId: 'opt', importedAt: '2026-01-01T00:00:00Z' };
const parse = (lines) => analyzeCart(lines.join('\n'), context, 'gmarket').parsed;

// 할인 상품은 할인 후 금액과 '상품 삭제'가 각각 다른 줄에 온다.
const row = ({ name = null, option = null, quantity = 1, price, sale = null, before = [], after = [] }) => [
  ...(name === null ? [] : ['상품이미지']), '구매할 상품 상세 정보', ...(name === null ? [] : ['상품명:', name]),
  ...before,
  ...(option === null ? [] : ['옵션선택 정보', ...[option].flat()]),
  '상품수량', String(quantity), '상품 수 1 증가상품 수 1 감소', '쿠폰적용',
  ...(sale === null ? [`상품 금액 :${price}원상품 삭제`] : [`상품 금액 :${price}원`, `${sale}원`, '상품 삭제']),
  ...after,
];
const subtotal = (seller, merchandise, discount, shipping, payable) => [
  `${seller}에서 담은 장바구니 상품 소계`, '상품금액', `${merchandise}원빼기`, '할인금액', `${discount}원더하기`,
  '배송비', `${shipping}계산값은`, '주문금액', `${payable}원`,
];

test('할인 상품 뒤에 옵션만 이어지는 행을 각각 남긴다', () => {
  const result = parse([
    '합성상사으로 이동', '',
    ...row({ name: '합성 블록 액자', option: '색상가', quantity: 3, price: '16,500', sale: '15,000' }),
    ...row({ option: '색상나', quantity: 5, price: '27,500', sale: '25,000' }),
    ...row({ option: '색상다', quantity: 1, price: '5,500', sale: '5,000' }),
    ...subtotal('합성상사', '49,500', '4,500', '무료배송', '45,000'),
  ]);
  assert.deepEqual(result.items.map((i) => [i.productName, i.option, i.quantity, i.displayedOriginalAmount, i.displayedPayableAmount]), [
    ['합성 블록 액자', '색상가', 3, 16500, 15000],
    ['합성 블록 액자', '색상나', 5, 27500, 25000],
    ['합성 블록 액자', '색상다', 1, 5500, 5000],
  ]);
  assert.ok(result.items.every((i) => !i.warnings.some((w) => w.code === 'price' && /반복/.test(w.message))));
});

test('할인 상품들 뒤의 배송비 한 줄을 같은 묶음으로 연결한다', () => {
  const result = parse([
    '합성상사으로 이동', '',
    ...row({ name: '합성 명찰 집게', quantity: 3, price: '4,500', sale: '4,200' }),
    ...row({ name: '합성 명찰 케이스', price: '8,500', sale: '7,900', after: ['배송비100,000원 이상 구매 시 무료3,000원'] }),
    ...subtotal('합성상사', '0', '0', '0원', '0'),
  ]);
  assert.equal(result.shippingGroups.length, 1);
  assert.deepEqual(result.shippingGroups[0].itemIds, result.items.map((i) => i.id));
  assert.deepEqual([result.shippingGroups[0].displayedFee, result.shippingGroups[0].freeShippingThreshold], [3000, 100000]);
});

test("'배송비 포함 최저가' 광고는 배송비 줄로 읽지 않는다", () => {
  const ad = ['같은 상품 중 배송비 포함 최저가!', '바이박스 썸네일', '최저가', '2,000원쿠폰적용가', '', '장바구니 담기'];
  const result = parse([
    '합성상사으로 이동', '',
    ...row({ name: '합성 인화지', quantity: 4, price: '20,000', after: [...ad, '배송비80,000원 이상 구매 시 무료3,000원'] }),
    ...subtotal('합성상사', '0', '0', '0원', '0'),
    '합성문구으로 이동', '',
    ...row({ name: '합성 포인터', price: '24,000', sale: '22,000', after: ad }),
    ...subtotal('합성문구', '24,000', '2,000', '무료배송', '22,000'),
  ]);
  const [paper, pointer] = result.items;
  assert.deepEqual([paper.displayedShippingFee, paper.freeShippingThreshold, paper.displayedPayableAmount], [3000, 80000, 20000]);
  assert.deepEqual([pointer.shippingType, pointer.displayedShippingFee, pointer.displayedPayableAmount], ['free', 0, 22000]);
});

test('옵션이 여러 줄이면 모두 남기고 추가구성도 옵션에 붙인다', () => {
  const result = parse([
    '합성상사으로 이동', '',
    ...row({ name: '합성 약병', option: ['마개선택긴마개', '용량선택30cc (+500원)', '종류말랑이'], price: '7,100' }),
    ...row({ name: '합성 라벨기', before: ['추가구성 정보', '합성 호환 테이프 (+2,200원)1개'], price: '68,200' }),
    ...row({ option: '색상검정', price: '1,000' }),
    ...subtotal('합성상사', '0', '0', '0원', '0'),
  ]);
  assert.deepEqual(result.items.map((i) => [i.productName, i.option]), [
    ['합성 약병', '마개선택긴마개 / 용량선택30cc (+500원) / 종류말랑이'],
    ['합성 라벨기', '추가구성: 합성 호환 테이프 (+2,200원)1개'],
    ['합성 라벨기', '색상검정'],
  ]);
});

test('판매 종료 상품은 남기되 선택을 해제하고 합계 대조에서 뺀다', () => {
  const result = parse([
    '합성상사으로 이동', '',
    ...row({ name: '합성 플러그', price: '15,300' }),
    '상품이미지', '구매할 상품 상세 정보', '상품명:', '합성 단종 충전기', '옵션선택 정보', '색상검정',
    '판매 종료되어 주문할 수 없습니다.', '상품 삭제',
    ...subtotal('합성상사', '15,300', '0', '무료배송', '15,300'),
  ]);
  const [plug, gone] = result.items;
  assert.equal(plug.selected, true);
  assert.equal(plug.priceVerified, true);
  assert.deepEqual([gone.option, gone.selected], ['색상검정', false]);
  assert.ok(gone.warnings.some((w) => w.code === 'selection' && /판매 종료/.test(w.message)));
});
