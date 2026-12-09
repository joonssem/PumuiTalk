import type { Shop } from '../../../parsers/types.ts';
import { shopNames, shops } from '../model.ts';
import './shops.css';

// 쿠팡 바로가기는 학교에서 다시 쓸 수 있는지 사용자가 확인한 뒤 켠다.
const linkedShops = shops.filter((shop): shop is Exclude<Shop, 'coupang'> => shop !== 'coupang');
// 공개 홈페이지로만 이동한다. 학교 계정·상품·장바구니 정보는 URL에 넣지 않는다.
const homeUrls: Record<Exclude<Shop, 'coupang'>, string> = {
  gmarket: 'https://www.gmarket.co.kr/',
  iscreammall: 'https://www.i-screammall.co.kr/',
  elevenst: 'https://www.11st.co.kr/',
  yes24: 'https://www.yes24.com/',
  emart: 'https://emart.ssg.com/',
  kyobo: 'https://www.kyobobook.co.kr/',
};

export function ShopShortcuts() {
  return <nav className="shop-shortcuts" aria-label="쇼핑몰 바로가기">
    <div className="shop-shortcuts-heading"><strong>쇼핑몰 바로가기</strong><span>새 탭에서 열려요</span></div>
    <ul>{linkedShops.map(shop => <li key={shop}>
      <a href={homeUrls[shop]} target="_blank" rel="noopener noreferrer"
        aria-label={`${shopNames[shop]} (새 탭에서 열기)`}>{shopNames[shop]} <span aria-hidden="true">↗</span></a>
    </li>)}<li><span className="shop-shortcuts-unavailable" aria-disabled="true">쿠팡 <small>사용 재개 확인 전</small></span></li></ul>
  </nav>;
}
