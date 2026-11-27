import type { Shop } from '../parsers/types.ts';
import { anchorHrefs } from './inspect.ts';

/**
 * 합성 검증으로 준비한 제한적 주소 규칙. 실제 HTML의 품목 대응 전에는 자동 적용하지 않는다.
 * 옵션·수량은 URL에서 추출하지 않는다. 상품을 여는 대표 주소만 반환한다.
 */
export function normalizeProductLink(href: string, shop: Shop): string | null {
  try {
    const value = href.trim();
    if (/[\u0000-\u0020\u007f]/.test(value)) return null;
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (shop === 'gmarket') {
      if (url.hostname !== 'item.gmarket.co.kr' || !/^\/Item\/?$/i.test(url.pathname)) return null;
      const ids = [...url.searchParams].filter(([key]) => key.toLowerCase() === 'goodscode');
      if (ids.length !== 1 || !/^\d+$/.test(ids[0][1])) return null;
      return `https://item.gmarket.co.kr/Item?goodscode=${ids[0][1]}`;
    }
    if (shop === 'elevenst') {
      if (!['11st.co.kr', 'www.11st.co.kr', 'm.11st.co.kr'].includes(url.hostname)) return null;
      const id = /^\/products\/(\d+)\/?$/i.exec(url.pathname)?.[1];
      return id ? `https://www.11st.co.kr/products/${id}` : null;
    }
    if (shop === 'yes24') {
      if (!['yes24.com', 'www.yes24.com', 'm.yes24.com'].includes(url.hostname)) return null;
      const id = /^\/(?:Product\/)?Goods\/(\d+)\/?$/i.exec(url.pathname)?.[1];
      return id ? `https://www.yes24.com/Product/Goods/${id}` : null;
    }
    // 나머지 쇼핑몰·다른 주소 형식은 실제 HTML 확인 후 규칙을 추가한다.
    return null;
  } catch { return null; }
}

export type ProductLinkExtraction = { status: 'extracted'; urls: string[] } | { status: 'too-large' };

/** 네트워크·DOM·저장소를 사용하지 않는다. 링크 목록은 메모리에서만 반환한다. */
export function extractProductLinks(html: string, shop: Shop): ProductLinkExtraction {
  if (html.length > 2_000_000) return { status: 'too-large' };
  const urls = new Set<string>();
  for (const href of anchorHrefs(html)) {
    const url = normalizeProductLink(href, shop);
    if (url !== null) urls.add(url);
  }
  return { status: 'extracted', urls: [...urls] };
}
