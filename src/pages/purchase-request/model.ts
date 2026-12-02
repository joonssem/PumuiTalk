import type { PurchaseItem, Shop } from '../../parsers/types.ts';

export const shopNames: Record<Shop, string> = { gmarket: 'G마켓', iscreammall: '아이스크림몰', elevenst: '11번가', yes24: 'YES24', emart: '이마트몰', kyobo: '교보문고', coupang: '쿠팡' };
export const allShops = Object.keys(shopNames) as Shop[];
// 준비 중 쇼핑몰은 분석·바로가기에 활성 항목으로 노출하지 않는다.
export const shops = allShops.filter(shop => shop !== 'coupang');
const id = () => crypto.randomUUID();

export function selectDraftItems(items: readonly PurchaseItem[]): PurchaseItem[] {
  return items.filter(item => item.selected && item.productName.trim());
}

export function createManualItem(shop: Shop, productName: string): PurchaseItem {
  return { id: id(), importBatchId: id(), shop, seller: null, productId: null, productName, option: null, productUrl: null,
    quantity: 1, unit: '개', selected: true, originalUnitPrice: null, discountedUnitPrice: null,
    displayedOriginalAmount: null, displayedPayableAmount: null, discountAmount: null, calculatedAmount: null,
    priceSource: 'unknown', priceVerified: false, shippingGroupId: null, displayedShippingFee: null,
    shippingType: 'unknown', freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: null,
    budgetName: null, purpose: null, parentItemId: null, importedAt: new Date().toISOString(),
    parserVersion: 'manual', warnings: [], sourceEvidence: [], userVerified: false };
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
