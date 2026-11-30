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

export function buildPurchasePreview(purpose: string, items: readonly PurchaseItem[]): string {
  const selected = items.filter(item => item.selected && item.productName.trim());
  if (!selected.length) return '';
  const formatWon = (value: number | null) => value === null ? '미확인' : `${value.toLocaleString('ko-KR')}원`;
  // 금액 확인 근거는 priceVerified(쇼핑몰 소계 대조) 또는 userVerified(담당자 확인)다.
  const confirmed = (item: PurchaseItem) => item.priceVerified || item.userVerified;
  // 값이 있지만 아직 확인하지 않은 금액에만 '확인 전'을 붙이고, 값이 없으면 '미확인'을 그대로 쓴다.
  const formatAmount = (item: PurchaseItem, value: number | null) =>
    value === null || confirmed(item) ? formatWon(value) : `${formatWon(value)}(확인 전)`;
  const lines = selected.map((item, index) => [
    `${index + 1}. ${item.productName.trim()} [${shopNames[item.shop]}]`,
    item.seller ? `판매업체 ${item.seller}` : '',
    item.budgetName ? `예산 ${item.budgetName}` : '',
    item.option ? `옵션 ${item.option}` : '',
    `수량 ${item.quantity === null ? '미확인' : `${item.quantity}${item.unit ?? '개'}`} · 단가 ${formatAmount(item, item.discountedUnitPrice)} · 상품금액 ${formatAmount(item, item.calculatedAmount)}`,
    item.productUrl ? `상품 URL ${item.productUrl}` : '',
  ].filter(Boolean).join('\n'));
  const total = selected.reduce((sum, item) => sum + (item.calculatedAmount ?? 0), 0);
  const unknown = selected.filter(item => item.calculatedAmount === null).length;
  const unconfirmed = selected.filter(item => item.calculatedAmount !== null && !confirmed(item)).length;
  const totalText = Number.isSafeInteger(total) ? formatWon(total) : '확인 필요';
  return [
    `(품의) ${purpose.replace(/\s+/g, ' ').trim() || '물품 구입'}`,
    ...lines,
    `확인 가능한 상품금액 합계 ${totalText}${unconfirmed ? ` (확인 전 금액 ${unconfirmed}개 포함)` : ''}\n`
      + (unknown ? `미확인 상품금액 ${unknown}개 · 배송비 별도` : '배송비 별도'),
  ].join('\n\n');
}
