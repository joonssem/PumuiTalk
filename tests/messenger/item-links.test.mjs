// 합성 HTML·상품명만 사용한다. 실제 쇼핑몰 서식 복사본의 형식은 별도로 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { anchorsWithText, attachProductLinks } from '../../src/clipboard/item-links.ts';

const item = (id, shop, productName, extra = {}) => ({ id, shop, productName, productId: null, productUrl: null, ...extra });

test('앵커의 주소와 보이는 글자를 함께 읽고 태그·엔티티·공백을 정리한다', () => {
  const anchors = [...anchorsWithText('<div><a href="https://a.test/1?x=1&amp;y=2"><span>합성&nbsp;상품</span>\n  <b>A</b></a><a href="/b"><img alt="사진"></a></div>')];
  assert.deepEqual(anchors, [
    { href: 'https://a.test/1?x=1&y=2', text: '합성 상품 A' },
    { href: '/b', text: '' },
  ]);
});

test('상품명과 글자가 같은 상품 링크를 대표 주소로 연결하고 사진 링크는 무시한다', () => {
  const html = '<a href="https://item.gmarket.co.kr/Item?goodsCode=111&amp;ver=9"><img alt=""></a>' +
    '<a href="https://item.gmarket.co.kr/Item?goodsCode=111&amp;ver=9">합성 연필 12자루</a>' +
    '<a href="https://item.gmarket.co.kr/Item?goodsCode=222">합성 지우개</a>';
  const result = attachProductLinks([item('a', 'gmarket', '합성 연필 12자루'), item('b', 'gmarket', '합성 지우개')], html);
  assert.equal(result.items[0].productUrl, 'https://item.gmarket.co.kr/Item?goodscode=111');
  assert.equal(result.items[0].productId, '111');
  assert.equal(result.items[1].productUrl, 'https://item.gmarket.co.kr/Item?goodscode=222');
  assert.deepEqual(result.summary, { linked: 2, total: 2 });
});

test('같은 상품의 옵션 행은 같은 상품 주소를 받는다', () => {
  const html = '<a href="https://www.11st.co.kr/products/555?trTypeCd=1">합성 색종이</a>';
  const result = attachProductLinks([item('a', 'elevenst', '합성 색종이', { option: '빨강' }), item('b', 'elevenst', '합성 색종이', { option: '파랑' })], html);
  assert.deepEqual(result.items.map(value => value.productUrl), ['https://www.11st.co.kr/products/555', 'https://www.11st.co.kr/products/555']);
});

test('같은 이름이 서로 다른 상품 주소로 이어지면 연결하지 않는다', () => {
  const html = '<a href="https://www.yes24.com/Product/Goods/1">합성 도서</a><a href="https://www.yes24.com/Product/Goods/2">합성 도서</a>';
  const result = attachProductLinks([item('a', 'yes24', '합성 도서')], html);
  assert.equal(result.items[0].productUrl, null);
  assert.deepEqual(result.summary, { linked: 0, total: 1 });
});

test('글자 공백·전각 차이는 같게 보고, 완전 일치가 없으면 유일하게 포함하는 링크만 쓴다', () => {
  const html = '<a href="https://www.yes24.com/Product/Goods/7">합성　도서  ＡＢＣ</a>' +
    '<a href="https://www.yes24.com/Product/Goods/8">[당일발송] 합성 공책 세트 10권</a>';
  const result = attachProductLinks([item('a', 'yes24', '합성 도서 ABC'), item('b', 'yes24', '합성 공책 세트 10권')], html);
  assert.equal(result.items[0].productUrl, 'https://www.yes24.com/Product/Goods/7');
  assert.equal(result.items[1].productUrl, 'https://www.yes24.com/Product/Goods/8');
});

test('짧은 이름의 부분 일치나 여러 링크가 포함 관계면 연결하지 않는다', () => {
  const html = '<a href="https://www.yes24.com/Product/Goods/1">합성 풀 대용량</a><a href="https://www.yes24.com/Product/Goods/2">합성 풀 소형</a>';
  const result = attachProductLinks([item('a', 'yes24', '합성 풀')], html);
  assert.equal(result.items[0].productUrl, null);
});

test('다른 쇼핑몰·위장 도메인·스크립트 주소는 연결하지 않는다', () => {
  const html = '<a href="https://item.gmarket.co.kr.evil.test/Item?goodscode=1">합성 가위</a>' +
    '<a href="javascript:alert(1)">합성 가위</a><a href="https://www.11st.co.kr/products/9">합성 가위</a>';
  const result = attachProductLinks([item('a', 'gmarket', '합성 가위')], html);
  assert.equal(result.items[0].productUrl, null);
});

test('주소 규칙이 아직 없는 쇼핑몰은 같은 쇼핑몰 주소만 해시를 빼고 연결한다', () => {
  const html = '<a href="https://emart.ssg.com/item/itemView.ssg?itemId=1000#reviews">합성 물티슈</a>' +
    '<a href="//www.kyobobook.co.kr/product/detail/S000001">합성 사전</a>';
  const result = attachProductLinks([item('a', 'emart', '합성 물티슈'), item('b', 'kyobo', '합성 사전')], html);
  assert.equal(result.items[0].productUrl, 'https://emart.ssg.com/item/itemView.ssg?itemId=1000');
  assert.equal(result.items[1].productUrl, 'https://www.kyobobook.co.kr/product/detail/S000001');
});

test('이미 있는 주소는 덮어쓰지 않고 서식이 없으면 그대로 둔다', () => {
  const existing = item('a', 'yes24', '합성 도서', { productUrl: 'https://www.yes24.com/Product/Goods/3', productId: '3' });
  const html = '<a href="https://www.yes24.com/Product/Goods/4">합성 도서</a>';
  assert.equal(attachProductLinks([existing], html).items[0].productUrl, 'https://www.yes24.com/Product/Goods/3');
  assert.deepEqual(attachProductLinks([item('b', 'yes24', '합성 도서')], ''), { items: [item('b', 'yes24', '합성 도서')], summary: { linked: 0, total: 1 } });
});

test('지나치게 큰 서식이나 긴 주소는 연결하지 않는다', () => {
  const long = `<a href="https://emart.ssg.com/item/itemView.ssg?itemId=1&amp;t=${'x'.repeat(400)}">합성 물티슈</a>`;
  assert.equal(attachProductLinks([item('a', 'emart', '합성 물티슈')], long).items[0].productUrl, null);
  assert.equal(attachProductLinks([item('a', 'yes24', '합성 도서')], 'x'.repeat(2_000_001)).items[0].productUrl, null);
});

test('물품이 많아 서식이 200만 자를 넘어도 상품 링크를 연결한다', () => {
  const pad = `style="${'x'.repeat(10_000)}"`;
  const items = Array.from({ length: 250 }, (_, index) => ({ id: `p${index}`, shop: 'gmarket', productName: `합성 학급 물품 ${1000 + index}`, productId: null, productUrl: null }));
  const html = items.map((entry, index) => `<div ${pad}><a href="https://item.gmarket.co.kr/Item?goodscode=${100000000 + index}">${entry.productName}</a></div>`).join('');
  assert.ok(html.length > 2_000_000);
  assert.deepEqual(attachProductLinks(items, html).summary, { linked: 250, total: 250 });
});
