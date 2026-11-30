// 합성 품목·HTML만 사용한다. 실제 복사본 검증 전에는 화면에 자동 적용하지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { proposeProductLinks } from '../../src/clipboard/link-proposals.ts';

const row = (id, shop = 'gmarket', productId = '123', productUrl = null) => ({ id, shop, productId, productUrl });
const anchor = (url) => `<a href="${url}">합성</a>`;

test('상품 ID가 일치한 대표 주소만 제안하고 추적값과 반복 앵커는 제거한다', () => {
  const items = [row('g'), row('y', 'yes24', '456'), row('e', 'elevenst', '789')];
  const before = structuredClone(items);
  const result = proposeProductLinks(items, [
    anchor('https://item.gmarket.co.kr/Item?goodscode=999'),
    anchor('https://item.gmarket.co.kr/Item?goodscode=123&amp;tracking=synthetic'),
    anchor('http://item.gmarket.co.kr/Item?goodscode=123'),
    anchor('https://www.yes24.com/Product/Goods/456'),
    anchor('https://www.11st.co.kr/products/789'),
  ].join(''));
  assert.equal(result.status, 'planned');
  assert.deepEqual(result.proposals, [
    { itemId: 'g', status: 'proposed', url: 'https://item.gmarket.co.kr/Item?goodscode=123' },
    { itemId: 'y', status: 'proposed', url: 'https://www.yes24.com/Product/Goods/456' },
    { itemId: 'e', status: 'proposed', url: 'https://www.11st.co.kr/products/789' },
  ]);
  assert.deepEqual(items, before);
});

test('이름·순서·개수가 같아도 ID가 없거나 다르면 연결하지 않는다', () => {
  const result = proposeProductLinks([row('a', 'gmarket', null), row('b', 'gmarket', '999')],
    anchor('https://item.gmarket.co.kr/Item?goodscode=123'));
  assert.deepEqual(result.proposals, [
    { itemId: 'a', status: 'missing-id' }, { itemId: 'b', status: 'not-found' },
  ]);
});

test('같은 상품 ID의 여러 옵션·분할 행 또는 중복 행 ID는 모호한 상태로 남긴다', () => {
  const result = proposeProductLinks([row('a'), row('b'), row('dup', 'yes24', '456'), row('dup', 'yes24', '789')],
    anchor('https://item.gmarket.co.kr/Item?goodscode=123') + anchor('https://yes24.com/goods/456'));
  assert.deepEqual(result.proposals.map(p => p.status), ['ambiguous', 'ambiguous', 'ambiguous', 'ambiguous']);
});

test('다른 쇼핑몰의 같은 ID·위장 주소·실행 코드·중복 식별자는 제안하지 않는다', () => {
  const result = proposeProductLinks([row('a')], [
    anchor('https://www.yes24.com/Product/Goods/123'),
    anchor('https://item.gmarket.co.kr.evil.test/Item?goodscode=123'),
    anchor('https://item.gmarket.co.kr/Item?goodscode=123&amp;goodscode=999'),
    '<script>' + anchor('https://item.gmarket.co.kr/Item?goodscode=123') + '</script>',
  ].join(''));
  assert.deepEqual(result.proposals, [{ itemId: 'a', status: 'not-found' }]);
});

test('이미 있는 URL을 덮어쓰거나 준비 중 쇼핑몰·미검증 주소 형식을 처리하지 않는다', () => {
  const result = proposeProductLinks([row('kept', 'gmarket', '123', 'https://synthetic.test/old'), row('c', 'coupang'), row('k', 'kyobo')],
    anchor('https://item.gmarket.co.kr/Item?goodscode=123'));
  assert.deepEqual(result.proposals, [
    { itemId: 'kept', status: 'existing' }, { itemId: 'c', status: 'unsupported-shop' }, { itemId: 'k', status: 'unsupported-shop' },
  ]);
});

test('큰 입력은 계획을 생성하지 않고 원문·무관한 주소는 결과에 남기지 않는다', () => {
  assert.deepEqual(proposeProductLinks([row('a')], 'x'.repeat(2_000_001)), { status: 'too-large', proposals: [] });
  const result = proposeProductLinks([row('a')], anchor('https://unknown.test/private-synthetic') + 'synthetic-private-text');
  assert.doesNotMatch(JSON.stringify(result), /private|unknown\.test/);
});
