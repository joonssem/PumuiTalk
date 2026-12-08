import type { PurchaseItem, Shop } from '../parsers/types.ts';
import { productIdFromUrl } from '../parsers/product-id.ts';
import { anchorTags, decodeAttribute, shopOf } from './inspect.ts';
import { normalizeProductLink } from './product-links.ts';

type LinkItem = Pick<PurchaseItem, 'id' | 'shop' | 'productName' | 'productId' | 'productUrl'>;
export type LinkSummary = { linked: number; total: number };

// 물품 수백 개를 복사한 서식은 화면 꾸밈 정보 때문에 수백만 자가 된다.
const MAX_HTML = 40_000_000;
/** 앵커 하나에서 읽을 내용 길이. 닫히지 않은 앵커가 많아도 느려지지 않게 한다. */
const MAX_ANCHOR = 20_000;
const MAX_URL = 300;
/** 포함 관계로 연결할 때 품목명의 최소 길이(공백 제외). 짧은 이름은 다른 상품과 겹치기 쉽다. */
const MIN_CONTAINED_NAME = 6;
const precise: readonly Shop[] = ['gmarket', 'elevenst', 'yes24'];

/** 앵커 주소와 화면에 보이는 글자. DOM·리소스 로딩 없이 문자 분석만 한다. */
export function* anchorsWithText(html: string): Generator<{ href: string; text: string }> {
  const lower = html.toLowerCase();
  for (const { href, contentStart } of anchorTags(html)) {
    const close = lower.indexOf('</a', contentStart);
    const inner = html.slice(contentStart, Math.min(close < 0 ? html.length : close, contentStart + MAX_ANCHOR));
    const text = decodeAttribute(inner.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ')).replace(/\s+/g, ' ').trim();
    yield { href, text };
  }
}

/** 같은 쇼핑몰의 상품 주소만 남긴다. 규칙이 있는 쇼핑몰은 대표 주소로, 나머지는 해시만 뺀 원래 주소로 둔다. */
function productUrlFor(href: string, shop: Shop): string | null {
  const absolute = href.trim().startsWith('//') ? `https:${href.trim()}` : href;
  if (precise.includes(shop)) return normalizeProductLink(absolute, shop);
  try {
    const url = new URL(absolute);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (shopOf(url.hostname) !== shop) return null;
    url.hash = '';
    url.protocol = 'https:';
    const value = url.toString();
    return value.length <= MAX_URL ? value : null;
  } catch { return null; }
}

const key = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

/** 하나의 상품 주소로만 이어질 때 그 주소. 없거나 둘 이상이면 null. */
const only = (urls: Set<string>) => urls.size === 1 ? [...urls][0] : null;

/**
 * 장바구니 서식(HTML) 복사본의 상품 링크를 품목에 연결한다.
 * 앵커 글자가 품목명과 같은 링크를 쓰고, 없으면 품목명을 포함하는 링크가 한 상품뿐일 때만 쓴다.
 * 같은 이름이 서로 다른 상품으로 이어지면 연결하지 않으며 이미 있는 주소는 덮어쓰지 않는다.
 * HTML은 호출 중에만 사용하고 저장·전송하지 않는다.
 */
export function attachProductLinks<T extends LinkItem>(items: readonly T[], html: string): { items: T[]; summary: LinkSummary } {
  const count = (list: readonly T[]) => ({ linked: list.filter(item => item.productUrl !== null).length, total: list.length });
  if (!html || html.length > MAX_HTML) return { items: [...items], summary: count(items) };
  const anchors = [...anchorsWithText(html)].filter(anchor => anchor.text !== '').map(anchor => ({ ...anchor, key: key(anchor.text) }));
  const linked = items.map(item => {
    if (item.productUrl !== null) return item;
    const name = key(item.productName);
    if (!name) return item;
    const urlsWhere = (match: (anchorKey: string) => boolean) => new Set(anchors
      .filter(anchor => match(anchor.key))
      .map(anchor => productUrlFor(anchor.href, item.shop))
      .filter((url): url is string => url !== null));
    const exact = urlsWhere(anchorKey => anchorKey === name);
    let url = exact.size > 0 ? only(exact) : null;
    if (exact.size === 0 && name.replace(/\s/g, '').length >= MIN_CONTAINED_NAME) url = only(urlsWhere(anchorKey => anchorKey.includes(name)));
    if (url === null) return item;
    return { ...item, productUrl: url, productId: item.productId ?? productIdFromUrl(item.shop, url) };
  });
  return { items: linked, summary: count(linked) };
}
