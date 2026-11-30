export type Shop = 'gmarket' | 'iscreammall' | 'elevenst' | 'yes24' | 'emart' | 'kyobo' | 'coupang';
export type Won = number;
export type Evidence = { start: number; end: number; kind: string };
export type Warning = {
  code: 'price' | 'quantity' | 'shipping' | 'subtotal' | 'selection' | 'duplicate' | 'boundary';
  message: string;
  evidence?: Evidence;
};
export type NormalizedInput = {
  text: string;
  // 정규화 UTF-16 구간에 대응하는 원문 UTF-16 구간
  sourceSpan(start: number, end: number): { start: number; end: number };
};
export type Detection = {
  status: 'detected' | 'uncertain' | 'mixed' | 'unsupported' | 'preparing';
  shop: Shop | null;
  candidates: { shop: Shop; score: number; evidence: Evidence[] }[];
};
export type ShippingType = 'free' | 'paid' | 'conditional' | 'bundle' | 'unknown';

export interface PurchaseItem {
  id: string;
  importBatchId: string;
  shop: Shop;
  seller: string | null;
  productId: string | null;
  productName: string;
  option: string | null;
  productUrl: string | null;
  quantity: number | null;
  unit: string | null;
  selected: boolean;
  originalUnitPrice: Won | null;
  discountedUnitPrice: Won | null;
  displayedOriginalAmount: Won | null;
  displayedPayableAmount: Won | null;
  discountAmount: Won | null;
  calculatedAmount: Won | null;
  priceSource: 'unit' | 'line-total' | 'user' | 'unknown';
  priceVerified: boolean;
  /** 쿠폰 적용 전·후 금액이 각각 업체 소계와 대조됐는지. 두 금액이 있는 G마켓 품목에만 둔다. */
  amountVerification?: { beforeCoupon: boolean; afterCoupon: boolean };
  shippingGroupId: string | null;
  displayedShippingFee: Won | null;
  shippingType: ShippingType;
  freeShippingThreshold: Won | null;
  shippingFeeConfirmed: boolean;
  budgetId: string | null;
  budgetName: string | null;
  purpose: string | null;
  parentItemId: string | null;
  importedAt: string;
  parserVersion: string;
  warnings: Warning[];
  sourceEvidence: Evidence[];
  userVerified: boolean;
}
export interface ShippingGroup {
  id: string;
  shop: Shop;
  seller: string | null;
  itemIds: string[];
  displayedFee: Won | null;
  freeShippingThreshold: Won | null;
  expectedFee: Won | null;
  confirmedFee: Won | null;
  confirmedAt: string | null;
  budgetId: string | null;
}
export interface SellerSubtotal {
  seller: string | null;
  itemIds: string[];
  merchandise: Won | null;
  discount: Won | null;
  shipping: Won | null;
  payable: Won | null;
  selectionScope: 'all' | 'subset' | 'unknown';
  evidence: Evidence[];
}
export interface ParseResult {
  items: PurchaseItem[];
  shippingGroups: ShippingGroup[];
  sellerSubtotals: SellerSubtotal[];
  warnings: Warning[];
}
export interface ShopParser {
  readonly shop: Shop;
  parse(input: NormalizedInput, context: {
    importBatchId: string;
    importedAt: string;
  }): ParseResult;
}
