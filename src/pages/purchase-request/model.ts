import type { PurchaseItem, Shop } from '../../parsers/types.ts';

export { allShops, shopNames, shops } from '../../domain/shop.ts';
export { createManualItem } from '../../domain/purchase/item.ts';

export function selectDraftItems(items: readonly PurchaseItem[]): PurchaseItem[] {
  return items.filter(item => item.selected && item.productName.trim());
}

export function editItem(item: PurchaseItem, changes: Partial<PurchaseItem>): PurchaseItem {
  const next = { ...item, ...changes };
  if ('quantity' in changes || 'discountedUnitPrice' in changes) {
    const total = (next.quantity ?? 0) * (next.discountedUnitPrice ?? 0);
    next.calculatedAmount = next.quantity !== null && next.discountedUnitPrice !== null && Number.isSafeInteger(total) ? total : null;
    next.priceVerified = false;
    next.userVerified = false;
    // 수량이나 단가를 고치면 장바구니 표시 금액은 옛 값이 된다. 분할 등은 계산 금액을 기준으로 한다.
    next.priceSource = 'user';
  }
  if ('quantity' in changes || 'selected' in changes) next.shippingFeeConfirmed = false;
  return next;
}

export function filterItems(items: PurchaseItem[], query: string, shop: Shop | 'all', selection: 'all' | 'selected' | 'unselected'): PurchaseItem[] {
  const term = query.trim().toLocaleLowerCase();
  return items.filter(item => (shop === 'all' || item.shop === shop)
    && (selection === 'all' || item.selected === (selection === 'selected'))
    && [item.productName, item.seller, item.option].some(value => value?.toLocaleLowerCase().includes(term)));
}
