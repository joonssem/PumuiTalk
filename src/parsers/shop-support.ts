import type { Shop } from './types.ts';

// 실제 복사본의 행·금액·선택·배송 묶음을 검증한 후에만 준비 상태를 해제한다.
export const COUPANG_PREPARATION_NOTICE = '쿠팡 장바구니 분석을 준비 중입니다. 실제 복사본 확인 후 지원할 예정이며, 지금은 품목과 금액을 가져오지 않습니다.';
export function isPreparingShop(shop: Shop | null): shop is 'coupang' {
  return shop === 'coupang';
}
