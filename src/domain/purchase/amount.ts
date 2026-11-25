// 상품금액의 사람 확인. 소계 대조(priceVerified) 또는 사용자 확인(userVerified)이 있으면 확인 금액이다.
import type { PurchaseItem } from '../../parsers/types.ts';

export function isAmountConfirmed(item: Pick<PurchaseItem, 'priceVerified' | 'userVerified'>): boolean {
  return item.priceVerified || item.userVerified;
}

/** 상품금액이 있어야 확인할 수 있다. */
export function canConfirmAmount(item: Pick<PurchaseItem, 'calculatedAmount'>): boolean {
  return item.calculatedAmount !== null;
}

/** 사용자의 '금액 확인' 체크를 반영한 사본. 상품금액이 없으면 확인하지 않는다. 수량·단가 수정 시 해제는 editItem이 한다. */
export function setAmountConfirmed(item: PurchaseItem, confirmed: boolean): PurchaseItem {
  return { ...item, userVerified: confirmed && canConfirmAmount(item) };
}
