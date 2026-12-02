import type { Shop } from './types.ts';

/** 상세 URL에서 상품 ID를 뽑는다. 파서와 장바구니 대조가 같은 규칙을 쓴다. 규칙이 없는 쇼핑몰은 null. */
export function productIdFromUrl(shop: Shop, url: string | null): string | null {
  if (!url) return null;
  switch (shop) {
    case 'gmarket': return /goodscode=(\d+)/i.exec(url)?.[1] ?? /\/item\/(\d+)/i.exec(url)?.[1] ?? null;
    case 'elevenst': return /\/products\/(\d+)/i.exec(url)?.[1] ?? /[?&](?:prdNo|productNo)=(\d+)/i.exec(url)?.[1] ?? null;
    case 'yes24': return /\/goods\/(\d+)/i.exec(url)?.[1] ?? null;
    default: return null;
  }
}
