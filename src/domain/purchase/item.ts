import type { PurchaseItem, Shop } from '../../parsers/types.ts';

const id = () => crypto.randomUUID();

/** 빈 품목. 화면의 직접 추가는 없고 테스트·합성 데모·분할 등 내부에서만 쓴다. */
export function createManualItem(shop: Shop, productName: string): PurchaseItem {
  return { id: id(), importBatchId: id(), shop, seller: null, productId: null, productName, option: null, productUrl: null,
    quantity: 1, unit: '개', selected: true, originalUnitPrice: null, discountedUnitPrice: null,
    displayedOriginalAmount: null, displayedPayableAmount: null, discountAmount: null, calculatedAmount: null,
    priceSource: 'unknown', priceVerified: false, shippingGroupId: null, displayedShippingFee: null,
    shippingType: 'unknown', freeShippingThreshold: null, shippingFeeConfirmed: false, budgetId: null,
    budgetName: null, purpose: null, parentItemId: null, importedAt: new Date().toISOString(),
    parserVersion: 'manual', warnings: [], sourceEvidence: [], userVerified: false };
}
