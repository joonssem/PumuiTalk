// 합성 HTML과 URL만 사용한다. 쇼핑몰 실제 클립보드 형식은 별도로 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectClipboard, inspectPaste } from '../../src/clipboard/inspect.ts';

test('G마켓 상품 식별자 키의 대소문자를 구분하지 않고 중복 키는 상품 후보에서 제외한다', () => {
  assert.equal(inspectClipboard('', '<a href="https://item.gmarket.co.kr/Item?GoodsCode=123">합성</a>').shops.gmarket.products, 1);
  const html = '<a href="https://item.gmarket.co.kr/Item?GoodsCode=123">합성</a>' +
    '<a href="https://item.gmarket.co.kr/Item?goodscode=123">합성</a>' +
    '<a href="https://item.gmarket.co.kr/Item?goodsCode=456&amp;goodscode=789">합성</a>';
  const result = inspectClipboard('', html);
  assert.deepEqual(result.shops.gmarket, { links: 3, products: 1 });
});

test('일반 텍스트와 HTML의 링크 포함 여부를 구분하고 같은 상품 반복 링크는 하나로 센다', () => {
  const result = inspectClipboard('상품명만 있음', `<a href="https://item.gmarket.co.kr/Item?goodscode=123&amp;tracking=private">상품</a>
    <a href='http://item.gmarket.co.kr/Item?goodscode=123'>사진</a>
    <a href=https://www.yes24.com/Product/Goods/456>도서</a>`);
  assert.equal(result.hasHtml, true);
  assert.equal(result.plainLinkCount, 0);
  assert.equal(result.htmlLinkCount, 3);
  assert.equal(result.shops.gmarket.products, 1);
  assert.equal(result.shops.yes24.products, 1);
  assert.doesNotMatch(JSON.stringify(result), /tracking|private|goodscode|상품명/);
});

test('네 쇼핑몰 도메인은 구분하되 확인되지 않은 상품 형식은 추정하지 않는다', () => {
  const result = inspectClipboard('', `<a href="https://www.11st.co.kr/products/321">물품</a>
    <a href="https://www.i-screammall.co.kr/goods/view?no=4">물품</a>
    <a href="https://www.gmarket.co.kr/">홈</a>`);
  assert.equal(result.shops.elevenst.products, 1);
  assert.equal(result.shops.iscreammall.links, 1);
  assert.equal(result.shops.iscreammall.products, 0);
  assert.equal(result.shops.gmarket.links, 1);
  assert.equal(result.shops.gmarket.products, 0);
});

test('실행 코드·이미지·주석·속성 문자열의 가짜 앵커를 읽거나 실행하지 않는다', () => {
  const result = inspectClipboard('', `<!-- <a href="https://yes24.com/goods/9"> -->
    <script>const x = '<a href="https://yes24.com/goods/10">';</script>
    <textarea><a href="https://yes24.com/goods/11"></textarea>
    <div title='<a href="https://yes24.com/goods/12">'></div>
    <img src="https://yes24.com/goods/13" onerror="alert(1)">
    <a data-href="https://yes24.com/goods/14">가짜</a>
    <A HREF="https://www.yes24.com/Product/Goods/15?x=1&#38;y=2">실제</A>`);
  assert.equal(result.htmlLinkCount, 1);
  assert.equal(result.shops.yes24.products, 1);
});

test('위장 도메인·계정 포함 URL·스크립트 주소·상대 주소는 쇼핑몰 링크로 인정하지 않는다', () => {
  const result = inspectClipboard('', `<a href="https://yes24.com.evil.test/goods/1"></a>
    <a href="https://name:secret@yes24.com/goods/2"></a>
    <a href="javascript:alert(1)"></a><a href="/goods/3"></a>
    <a href="https://evil.test/?next=https://yes24.com/goods/4"></a>`);
  assert.equal(result.shops.yes24.links, 0);
  assert.equal(result.shops.yes24.products, 0);
});

test('서식 없는 복사는 일반 텍스트의 링크만 집계하고 HTML이 있다고 가정하지 않는다', () => {
  const result = inspectClipboard('https://www.11st.co.kr/products/555', '');
  assert.equal(result.hasHtml, false);
  assert.equal(result.plainLinkCount, 1);
  assert.equal(result.htmlLinkCount, 0);
  assert.equal(result.shops.elevenst.products, 0);
});

test('붙여넣기 데이터 접근 실패와 큰 입력은 원문 없는 상태로 반환한다', () => {
  assert.deepEqual(inspectPaste({ getData() { throw Error('sensitive'); } }), { status: 'unavailable' });
  assert.equal(inspectPaste(null).status, 'unavailable');
  assert.equal(inspectClipboard('', 'x'.repeat(2_000_001)).status, 'too-large');
});

test('붙여넣기는 두 텍스트 형식만 읽고 결과에는 개수만 남긴다', () => {
  const requested = [];
  const result = inspectPaste({ getData(type) {
    requested.push(type);
    return type === 'text/html' ? '<a href="https://www.11st.co.kr/products/42">합성</a>' : '합성';
  } });
  assert.deepEqual(requested, ['text/plain', 'text/html']);
  assert.equal(result.status, 'inspected');
  assert.equal(result.shops.elevenst.products, 1);
  assert.doesNotMatch(JSON.stringify(result), /합성|https|products\/42/);
});

test('추가 쇼핑몰은 HTML 링크 존재만 세고 미검증 상품 주소를 확정하지 않는다', () => {
  const result = inspectClipboard('', '<a href="https://emart.ssg.com/item/view?itemId=1">합성</a><a href="https://product.kyobobook.co.kr/detail/TEST">합성</a>');
  assert.equal(result.shops.emart.links, 1);
  assert.equal(result.shops.kyobo.links, 1);
  assert.equal(result.shops.emart.products, 0);
  assert.equal(result.shops.kyobo.products, 0);
});
