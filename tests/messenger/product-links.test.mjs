// 합성 주소만 사용한다. 실제 쇼핑몰 HTML의 품목 대응은 별도 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProductLink, extractProductLinks } from '../../src/clipboard/product-links.ts';

test('기존에 확인한 세 쇼핑몰의 상품 주소만 HTTPS 대표 주소로 정리한다', () => {
  assert.equal(normalizeProductLink('http://item.gmarket.co.kr/Item?goodscode=123&utm_source=test#detail', 'gmarket'), 'https://item.gmarket.co.kr/Item?goodscode=123');
  assert.equal(normalizeProductLink('https://m.11st.co.kr/products/456?tracking=private', 'elevenst'), 'https://www.11st.co.kr/products/456');
  assert.equal(normalizeProductLink('https://www.yes24.com/Product/Goods/789?tracking=private', 'yes24'), 'https://www.yes24.com/Product/Goods/789');
});

test('다른 쇼핑몰·위장 호스트·인증·비표준 포트·리다이렉트 주소는 거부한다', () => {
  for (const url of [
    'https://item.gmarket.co.kr.evil.test/Item?goodscode=123',
    'https://evil.test/?next=https://item.gmarket.co.kr/Item?goodscode=123',
    'https://name:secret@item.gmarket.co.kr/Item?goodscode=123',
    'https://item.gmarket.co.kr:8443/Item?goodscode=123',
    'javascript:alert(1)', '/Item?goodscode=123',
    'https://www.yes24.com/Product/Goods/123',
    'https://item.gmarket.co.kr/login?goodscode=123',
  ]) assert.equal(normalizeProductLink(url, 'gmarket'), null);
});

test('중복 상품 식별자·빈 값·비숫자 값과 미검증 쇼핑몰 규칙을 거부한다', () => {
  for (const suffix of ['goodscode=1&goodscode=2', 'goodscode=', 'goodscode=abc', 'goodscode=1&GOODSCODE=2']) {
    assert.equal(normalizeProductLink(`https://item.gmarket.co.kr/Item?${suffix}`, 'gmarket'), null);
  }
  for (const shop of ['emart', 'kyobo', 'iscreammall']) assert.equal(normalizeProductLink('https://example.test/product/1', shop), null);
});

test('HTML 엔티티를 읽고 사진·제목 중복 링크를 하나로 정리하되 실행·외부 로딩하지 않는다', () => {
  const result = extractProductLinks(`<!-- <a href="https://www.yes24.com/Product/Goods/9"> -->
    <script>const x = '<a href="https://www.yes24.com/Product/Goods/8">';</script>
    <img src="https://example.test/tracker">
    <a href="https://www.yes24.com/Product/Goods/123?x=1&amp;y=2">합성 책</a>
    <a href='http://www.yes24.com/Product/Goods/123'>사진</a>
    <a href='https://www.yes24.com/Product/Goods/456'>다른 합성 책</a>`, 'yes24');
  assert.deepEqual(result, { status: 'extracted', urls: ['https://www.yes24.com/Product/Goods/123', 'https://www.yes24.com/Product/Goods/456'] });
});

test('분석 크기 제한과 미지원 주소는 구분하며 원문을 결과에 싣지 않는다', () => {
  assert.deepEqual(extractProductLinks('x'.repeat(2_000_001), 'gmarket'), { status: 'too-large' });
  assert.deepEqual(extractProductLinks('<a href="https://unknown.test/secret">개인자료</a>', 'gmarket'), { status: 'extracted', urls: [] });
});
