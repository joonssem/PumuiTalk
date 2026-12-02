// 모든 입력은 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { productIdFromUrl } from '../../src/parsers/product-id.ts';
import { productIdFromUrl as comparisonProductId } from '../../src/domain/approval/cart-comparison.ts';
import { shopNames, allShops } from '../../src/domain/shop.ts';
import { shopNames as pageShopNames, allShops as pageAllShops } from '../../src/pages/purchase-request/model.ts';
import { shopLabels } from '../../src/messenger/format.ts';

test('상세 URL의 상품 ID 규칙을 쇼핑몰별로 한 곳에서 적용한다', () => {
  const cases = [
    ['gmarket', 'https://item.gmarket.co.kr/Item?GoodsCode=1234567', '1234567'],
    ['gmarket', 'https://www.gmarket.co.kr/item/7654321', '7654321'],
    ['elevenst', 'https://www.11st.co.kr/products/111222', '111222'],
    ['elevenst', 'https://www.11st.co.kr/product/view?prdNo=333444', '333444'],
    ['yes24', 'https://www.yes24.com/Product/Goods/555666', '555666'],
    ['iscreammall', 'https://www.i-screammall.co.kr/goods/123', null],
    ['gmarket', null, null],
  ];
  for (const [shop, url, expected] of cases) {
    assert.equal(productIdFromUrl(shop, url), expected, `${shop} ${url}`);
    assert.equal(comparisonProductId(shop, url), expected, `대조 ${shop} ${url}`);
  }
});

test('쇼핑몰 표시 이름은 화면·메시지·출력이 같은 정의를 쓴다', () => {
  assert.equal(pageShopNames, shopNames);
  assert.equal(shopLabels, shopNames);
  assert.deepEqual(pageAllShops, allShops);
  assert.equal(shopNames.gmarket, 'G마켓');
});
