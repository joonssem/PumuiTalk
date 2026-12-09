// 품의 예상단가의 기준. G마켓 장바구니는 행마다 쿠폰 적용 전·후 금액을 함께 보여 준다.
// 쿠팡은 쿠폰이 적용된 품목에만 현재가와 쿠폰 할인액으로 적용 전 금액을 둔다.
// 다른 쇼핑몰의 두 금액(예: YES24 정가·판매가)은 쿠폰 가격이 아니므로 바꾸지 않는다.
import { NON_DIVISIBLE_MESSAGE } from '../../parsers/cartCommon.ts';
import type { PurchaseItem } from '../../parsers/types.ts';

export type PriceBasis = 'before-coupon' | 'after-coupon';
/** 쿠폰은 기한이 있어 품의 처리 전에 끝날 수 있으므로 적용 전 금액을 기본으로 한다. */
export const DEFAULT_PRICE_BASIS: PriceBasis = 'before-coupon';

export function hasCouponPrice(item: PurchaseItem): boolean {
  return (item.shop === 'gmarket' || item.shop === 'coupang') && item.displayedOriginalAmount !== null && item.displayedPayableAmount !== null
    && item.displayedOriginalAmount > item.displayedPayableAmount;
}

export interface PriceBasisResult {
  items: PurchaseItem[];
  /** 금액이 바뀐 품목. 사람의 금액 확인은 해제되고, 새 금액이 소계와 대조된 경우에만 확인 상태다. */
  changedIds: string[];
  /** 두 금액이 있지만 직접 고친 값이나 예산 분할 때문에 바꾸지 않은 품목. */
  skippedIds: string[];
}

export function applyPriceBasis(items: readonly PurchaseItem[], basis: PriceBasis): PriceBasisResult {
  const splitParents = new Set(items.map((item) => item.parentItemId).filter((id) => id !== null));
  const changedIds: string[] = [];
  const skippedIds: string[] = [];
  const next = items.map((item) => {
    if (!hasCouponPrice(item)) return item;
    if (item.priceSource === 'user' || item.parentItemId !== null || splitParents.has(item.id)) {
      skippedIds.push(item.id);
      return item;
    }
    const amount = (basis === 'before-coupon' ? item.displayedOriginalAmount : item.displayedPayableAmount) as number;
    if (item.quantity === null || item.calculatedAmount === null || item.calculatedAmount === amount) return item;
    changedIds.push(item.id);
    const unitPrice = amount % item.quantity === 0 ? amount / item.quantity : null;
    const checked = basis === 'before-coupon'
      ? item.amountVerification?.beforeCoupon : item.amountVerification?.afterCoupon;
    // 나누어떨어짐 경고는 지금 금액에 맞춘다.
    const warnings = item.warnings.filter((warning) => warning.message !== NON_DIVISIBLE_MESSAGE);
    if (unitPrice === null) warnings.push({ code: 'price', message: NON_DIVISIBLE_MESSAGE });
    return {
      ...item,
      warnings,
      calculatedAmount: amount,
      discountedUnitPrice: unitPrice,
      // 파서와 같이 단가가 정수일 때만 대조된 금액으로 본다. 근거가 없는 옛 품목은 확인을 해제한다.
      priceVerified: checked === true && unitPrice !== null,
      userVerified: false,
    };
  });
  return { items: next, changedIds, skippedIds };
}
