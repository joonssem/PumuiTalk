import type { Shop } from '../parsers/types.ts';

export type ClipboardInspection = {
  status: 'inspected'; hasHtml: boolean; hasPlainText: boolean;
  plainLinkCount: number; htmlLinkCount: number;
  /** HTML 앵커 수와 알려진 주소 규칙으로 중복 제거한 상품 후보 수. */
  shops: Record<Shop, { links: number; products: number }>;
} | { status: 'too-large' | 'unavailable' };

const MAX_LENGTH = 2_000_000;
export const decodeAttribute = (value: string) => value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, entity => {
  const named: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' };
  if (entity[1] !== '#') return named[entity.toLowerCase()] ?? entity;
  const hex = entity[2].toLowerCase() === 'x';
  const code = Number.parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
});

/** 진단용 제한적 문자 분석. DOM·리소스 로딩 없이 시작 앵커의 href만 읽는다. */
export function* anchorHrefs(html: string): Generator<string> {
  for (const anchor of anchorTags(html)) yield anchor.href;
}

/** 시작 앵커의 href와 앵커 내용이 시작하는 위치. href가 없는 앵커는 건너뛴다. */
export function* anchorTags(html: string): Generator<{ href: string; contentStart: number }> {
  const lower = html.toLowerCase();
  let cursor = 0;
  while (cursor < html.length) {
    const start = html.indexOf('<', cursor);
    if (start < 0) return;
    if (html.startsWith('<!--', start)) {
      const end = html.indexOf('-->', start + 4);
      if (end < 0) return;
      cursor = end + 3; continue;
    }
    let quote = '';
    let end = start + 1;
    for (; end < html.length; end++) {
      const char = html[end];
      if (quote) { if (char === quote) quote = ''; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === '>') break;
    }
    if (end === html.length) return;
    cursor = end + 1;
    const tag = /^<([a-z][\w:-]*)\b/i.exec(html.slice(start, end + 1));
    if (!tag) continue;
    const name = tag[1].toLowerCase();
    if (name === 'plaintext') return;
    if (/^(script|style|textarea|title|xmp|iframe|noembed|noframes|template)$/.test(name)) {
      const close = new RegExp(`</${name}\\s*>`, 'gi');
      close.lastIndex = cursor;
      const match = close.exec(lower);
      if (!match) return;
      cursor = close.lastIndex; continue;
    }
    if (name !== 'a') continue;
    const attributes = html.slice(start + tag[0].length, end);
    const attribute = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    for (const match of attributes.matchAll(attribute)) {
      if (match[1].toLowerCase() !== 'href') continue;
      yield { href: decodeAttribute(match[2] ?? match[3] ?? match[4] ?? ''), contentStart: cursor };
      break; // 브라우저처럼 중복 href의 첫 값만 사용한다.
    }
  }
}

export function shopOf(host: string): Shop | null {
  if (/(^|\.)gmarket\.(co\.kr|com)$/.test(host)) return 'gmarket';
  if (/(^|\.)11st\.co\.kr$/.test(host)) return 'elevenst';
  if (/(^|\.)yes24\.com$/.test(host)) return 'yes24';
  if (/(^|\.)i-?screammall\.(co\.kr|com)$/.test(host)) return 'iscreammall';
  if (host === 'emart.ssg.com') return 'emart';
  if (/(^|\.)kyobobook\.co\.kr$/.test(host)) return 'kyobo';
  if (['coupang.com', 'www.coupang.com', 'm.coupang.com', 'cart.coupang.com'].includes(host)) return 'coupang';
  return null;
}

function productKey(shop: Shop, url: URL): string | null {
  switch (shop) {
    case 'gmarket': {
      const ids = [...url.searchParams].filter(([key]) => key.toLowerCase() === 'goodscode');
      if (ids.length > 1) return null;
      return (ids.length === 1 && /^\d+$/.test(ids[0][1]) ? ids[0][1] : null)
        ?? /^\/item\/(\d+)\/?$/i.exec(url.pathname)?.[1] ?? null;
    }
    case 'elevenst': return /^\/products\/(\d+)\/?$/i.exec(url.pathname)?.[1]
      ?? ['prdNo', 'productNo'].map(key => url.searchParams.get(key)).find(value => value !== null && /^\d+$/.test(value)) ?? null;
    case 'yes24': return /^\/(?:Product\/)?Goods\/(\d+)\/?$/i.exec(url.pathname)?.[1] ?? null;
    // 실제 아이스크림몰 주소 형식 확인 전에는 상품으로 단정하지 않는다.
    default: return null;
  }
}

/** 입력은 호출 중에만 사용하며 반환값에는 원문·URL·상품 식별자를 포함하지 않는다. */
export function inspectClipboard(plain: string, html: string): ClipboardInspection {
  if (plain.length + html.length > MAX_LENGTH) return { status: 'too-large' };
  const shops: Extract<ClipboardInspection, { status: 'inspected' }>['shops'] = {
    gmarket: { links: 0, products: 0 }, iscreammall: { links: 0, products: 0 },
    elevenst: { links: 0, products: 0 }, yes24: { links: 0, products: 0 },
    emart: { links: 0, products: 0 }, kyobo: { links: 0, products: 0 },
    coupang: { links: 0, products: 0 },
  };
  const products = new Map<Shop, Set<string>>();
  let htmlLinkCount = 0;
  for (const href of anchorHrefs(html)) {
    htmlLinkCount++;
    try {
      const url = new URL(href);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) continue;
      const shop = shopOf(url.hostname);
      if (!shop) continue;
      shops[shop].links++;
      const key = productKey(shop, url);
      if (key !== null) {
        const keys = products.get(shop) ?? new Set<string>();
        keys.add(key); products.set(shop, keys); shops[shop].products = keys.size;
      }
    } catch { /* 잘못된 주소는 원문을 노출하지 않고 제외한다. */ }
  }
  return { status: 'inspected', hasHtml: html.length > 0, hasPlainText: plain.length > 0,
    plainLinkCount: [...plain.matchAll(/https?:\/\/[^\s<>"']+/gi)].length, htmlLinkCount, shops };
}

export function inspectPaste(data: Pick<DataTransfer, 'getData'> | null): ClipboardInspection {
  if (!data) return { status: 'unavailable' };
  try { return inspectClipboard(data.getData('text/plain'), data.getData('text/html')); }
  catch { return { status: 'unavailable' }; }
}
