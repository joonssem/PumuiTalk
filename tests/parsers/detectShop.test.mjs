// 모든 입력은 합성 데이터이다. 실제 장바구니 원본으로 검증하지 않았다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectShop } from '../../src/parsers/detectShop.ts';
import { normalizeInput } from '../../src/parsers/normalize.ts';

const detect = (raw) => detectShop(normalizeInput(raw));

test('detects G마켓 from domain and unique labels', () => {
  const raw = '[예스문구 이동](https://minishop.gmarket.co.kr/yes)\n상품명 [복사용지](https://item.gmarket.co.kr/Item?goodscode=1)\n옵션선택 정보 A4\n상품수량 2개';
  const result = detect(raw);
  assert.equal(result.status, 'detected');
  assert.equal(result.shop, 'gmarket');
  assert.equal(result.candidates[0].shop, 'gmarket');
});

test('detects 11번가 from button and total labels without a domain', () => {
  const result = detect('판매자 하늘상사\n상품 삭제\n쿠폰변경\n할인모음가 9,000원\n업체 주문합계 0원');
  assert.equal(result.status, 'detected');
  assert.equal(result.shop, 'elevenst');
});

test('detects 아이스크림몰 and YES24 by domain', () => {
  assert.equal(detect('https://www.i-screammall.com/goods/1').shop, 'iscreammall');
  assert.equal(detect('https://www.yes24.com/Product/Goods/1\n수량감소수량증가').shop, 'yes24');
});

test('does not treat a look-alike host as the shop domain', () => {
  const result = detect('https://notgmarket.co.kr/item');
  assert.equal(result.shop, null);
});

test('returns uncertain for truncated input with only weak hints', () => {
  const result = detect('상품수량 2개\n12,000원');
  assert.equal(result.status, 'uncertain');
  assert.equal(result.shop, null);
  assert.ok(result.candidates.length > 0);
});

test('returns uncertain with no candidates for empty or unrelated text', () => {
  assert.deepEqual(detect(''), { status: 'uncertain', shop: null, candidates: [] });
  assert.equal(detect('안녕하세요 오늘 회의 자료입니다.').status, 'uncertain');
});

test('returns unsupported for another shopping mall', () => {
  const result = detect('https://www.coupang.com/vp/products/1\n쿠팡 장바구니\n3,000원');
  assert.equal(result.status, 'unsupported');
  assert.equal(result.shop, null);
});

test('returns mixed when two shops have strong independent evidence', () => {
  const raw = 'https://item.gmarket.co.kr/Item?goodscode=1\n상품명 A\n옵션선택 정보 B\n'
    + 'https://www.11st.co.kr/products/2\n상품 삭제\n쿠폰변경\n업체 주문합계 0원';
  const result = detect(raw);
  assert.equal(result.status, 'mixed');
  assert.equal(result.shop, null);
  assert.deepEqual(result.candidates.map((c) => c.shop).sort(), ['elevenst', 'gmarket']);
});

test('a stray link from another shop does not make a clear cart mixed', () => {
  const raw = '[예스 이동]\n상품명 [A](https://item.gmarket.co.kr/Item?goodscode=1)\n옵션선택 정보 x\n상품수량 1개\n소계 상품금액 1원\n비교: yes24';
  assert.equal(detect(raw).status, 'detected');
});

test('evidence uses original positions for CRLF and entity input', () => {
  const raw = '장바구니\r\n&amp; https://item.gmarket.co.kr/Item?goodscode=1';
  const result = detect(raw);
  const domain = result.candidates[0].evidence.find((e) => e.kind === 'gmarket:domain');
  assert.ok(domain);
  assert.ok(raw.slice(domain.start, domain.end).includes('gmarket.co.kr'));
});

// 둘째 쇼핑몰 근거가 서로 다른 신호 둘 이상이면 점수 격차가 커도 혼합이다. (자체 검토 중간 6)
test('marks a clear cart with a multi-signal fragment of another shop as mixed', () => {
  const raw = '스마일배송\nhttps://item.gmarket.co.kr/Item?goodscode=1\n[예스 이동]\n상품명 A\n옵션선택 정보 x\n'
    + '상품수량 1개\n업체 소계 상품금액 1원\n상품 삭제\n쿠폰변경\n할인모음가 1,000원';
  const result = detect(raw);
  assert.equal(result.status, 'mixed');
  assert.equal(result.shop, null);
  assert.deepEqual(result.candidates.map((c) => c.shop), ['gmarket', 'elevenst']);
});

test('a single stray domain link of another shop stays detected under the current contract', () => {
  const raw = 'https://item.gmarket.co.kr/Item?goodscode=1\n스마일배송\n[예스 이동]\n상품명 A\n옵션선택 정보 x\n'
    + '상품수량 1개\n업체 소계 상품금액 1원\nhttps://www.11st.co.kr/products/1';
  const result = detect(raw);
  assert.equal(result.status, 'detected');
  assert.equal(result.shop, 'gmarket');
  assert.equal(result.candidates[1].shop, 'elevenst');
});

// 합성 입력. 실제 11번가 장바구니 복사본에는 도메인·브랜드명이 없고 스토어 블록 문구만 있다.
test('detects 11번가 from store-block labels without a domain or brand', () => {
  const text = ['합성상점스토어 찜하기합성상점', '합성 공책', '1쿠폰변경', '할인모음가', '1,000원',
    '장바구니에서 상품 삭제하기', '스토어 주문합계', '상품금액', '0원'].join('\n');
  const result = detectShop(normalizeInput(text));
  assert.deepEqual([result.status, result.shop], ['detected', 'elevenst']);
});

// 합성 입력. 실제 G마켓 장바구니 복사본에는 도메인·브랜드명이 없다.
test('detects G마켓 from seller-block labels without a domain or brand', () => {
  const text = ['합성상점으로 이동', '상품명:', '합성 공책', '상품수량', '1', '상품 수 1 증가상품 수 1 감소',
    '상품 금액 :1,000원상품 삭제', '합성상점에서 담은 장바구니 상품 소계', '상품금액', '1,000원'].join('\n');
  const result = detectShop(normalizeInput(text));
  assert.deepEqual([result.status, result.shop], ['detected', 'gmarket']);
});
