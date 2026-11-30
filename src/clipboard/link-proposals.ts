import type { PurchaseItem, Shop } from '../parsers/types.ts';
import { extractProductLinks } from './product-links.ts';

type LinkItem = Pick<PurchaseItem, 'id' | 'shop' | 'productId' | 'productUrl'>;
type SupportedShop = 'gmarket' | 'elevenst' | 'yes24';
export type LinkProposal =
  | { itemId: string; status: 'proposed'; url: string }
  | { itemId: string; status: 'existing' | 'missing-id' | 'not-found' | 'ambiguous' | 'unsupported-shop' };
export type LinkPlan = { status: 'planned'; proposals: LinkProposal[] } | { status: 'too-large'; proposals: [] };

const supported: readonly SupportedShop[] = ['gmarket', 'elevenst', 'yes24'];
const supports = (shop: Shop): shop is SupportedShop => supported.some(value => value === shop);
const identity = (shop: Shop, productId: string | null) => JSON.stringify([shop, productId]);

/** 이미 허용 규칙으로 정규화한 대표 주소에서만 ID를 읽는다. 옵션 ID로 해석하지 않는다. */
function normalizedId(url: string, shop: SupportedShop): string {
  const parsed = new URL(url);
  return shop === 'gmarket' ? parsed.searchParams.get('goodscode')! : parsed.pathname.split('/').at(-1)!;
}

/**
 * 실제 복사본 확인 전의 제안 계약. 화면·메시지·초안을 변경하거나 URL을 열지 않는다.
 * 원본의 상품 ID와 대표 상품 주소만 대조하며 옵션·판매자·가격 일치의 증거가 아니다.
 * 같은 상품의 옵션/분할 행은 임의 대응하지 않고 existing도 유효성 확인으로 취급하지 않는다.
 */
export function proposeProductLinks(items: readonly LinkItem[], html: string): LinkPlan {
  if (html.length > 2_000_000) return { status: 'too-large', proposals: [] };
  const itemCounts = new Map<string, number>();
  const identityCounts = new Map<string, number>();
  for (const item of items) {
    itemCounts.set(item.id, (itemCounts.get(item.id) ?? 0) + 1);
    const key = identity(item.shop, item.productId);
    identityCounts.set(key, (identityCounts.get(key) ?? 0) + 1);
  }
  const candidates = new Map<string, string>();
  for (const shop of supported) {
    const extracted = extractProductLinks(html, shop);
    if (extracted.status === 'too-large') return { status: 'too-large', proposals: [] };
    for (const url of extracted.urls) candidates.set(identity(shop, normalizedId(url, shop)), url);
  }
  const proposals = items.map((item): LinkProposal => {
    const itemId = item.id;
    if (item.productUrl) return { itemId, status: 'existing' };
    if (!supports(item.shop)) return { itemId, status: 'unsupported-shop' };
    if (item.productId === null || !/^\d+$/.test(item.productId)) return { itemId, status: 'missing-id' };
    const key = identity(item.shop, item.productId);
    if (itemCounts.get(item.id)! > 1 || identityCounts.get(key)! > 1) return { itemId, status: 'ambiguous' };
    const url = candidates.get(key);
    return url ? { itemId, status: 'proposed', url } : { itemId, status: 'not-found' };
  });
  return { status: 'planned', proposals };
}
