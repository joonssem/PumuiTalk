import type { Shop } from '../parsers/types.ts';

/** 쇼핑몰 표시 이름. 화면·V1 메시지·출력이 모두 이 값을 쓴다. 메시지 형식에 들어가므로 바꾸면 기존 메시지 읽기에 영향이 있다. */
export const shopNames: Readonly<Record<Shop, string>> = {
  gmarket: 'G마켓', iscreammall: '아이스크림몰', elevenst: '11번가', yes24: 'YES24',
  emart: '이마트몰', kyobo: '교보문고', coupang: '쿠팡',
};

export const allShops = Object.keys(shopNames) as Shop[];
/** 분석·바로가기에 활성 항목으로 노출하는 쇼핑몰. 준비 중(쿠팡)은 뺀다. */
export const shops = allShops.filter(shop => shop !== 'coupang');
