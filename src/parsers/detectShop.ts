import type { Detection, Evidence, NormalizedInput, Shop } from './types.ts';

// 점수 기준: 도메인 5, 고유 문구 3, 구조 패턴 2. 쇼핑몰별 규칙은 한 번씩만 가산한다.
export const STRONG_SCORE = 5;

type Rule = { kind: string; pattern: RegExp; score: number };

const host = (name: string) => new RegExp(`(?<![a-z0-9-])(?:[a-z0-9-]+\\.)*${name}`, 'i');

const rules: Record<Shop, Rule[]> = {
  coupang: [
    { kind: 'domain', pattern: /https?:\/\/(?:(?:www|m|cart)\.)?coupang\.com(?=[/:?#\s]|$)/i, score: 5 },
    { kind: 'cart-name', pattern: /쿠팡\s*장바구니/, score: 5 },
    // 실제 복사본에는 '쿠팡'이나 주소가 없다.
    { kind: 'section', pattern: /^\s*(?:로켓배송|판매자배송) 상품\s*$/m, score: 3 },
    { kind: 'option-delete', pattern: /^\s*옵션: [^\n]+\n\s*삭제\s*$/m, score: 2 },
    { kind: 'monthly', pattern: /^\s*한달구매 [\d.,]+[천만]?\+\s*$/m, score: 2 },
    { kind: 'seller-total', pattern: /상품가격[\d,]+원\s*\+\s*배송비/, score: 2 },
  ],
  emart: [
    { kind: 'domain', pattern: host('emart\\.ssg\\.com'), score: 5 },
    { kind: 'weekly', pattern: /쓱\s*주간배송/, score: 3 },
    { kind: 'keep-delete', pattern: /계속 담아두기\s*상품 삭제/, score: 3 },
    { kind: 'quantity-buttons', pattern: /주문수량빼기\s*주문수량더하기/, score: 2 },
  ],
  kyobo: [
    { kind: 'domain', pattern: host('kyobobook\\.co\\.kr'), score: 5 },
    { kind: 'pickup', pattern: /바로드림/, score: 3 },
    { kind: 'book-price', pattern: /\d+%\s*[\d,]+\s*원\s*[\d,]+\s*원\s*\([\d,]+P\)/, score: 2 },
    { kind: 'book-title', pattern: /\[(?:국내도서|서양도서|일본도서|외국도서)\]/, score: 1 },
  ],
  gmarket: [
    { kind: 'domain', pattern: host('gmarket\\.(?:co\\.kr|com)'), score: 5 },
    { kind: 'brand', pattern: /G\s?마켓|지마켓|스마일\s?(?:배송|클럽|프레시)/i, score: 3 },
    { kind: 'option-label', pattern: /옵션\s*선택\s*정보/, score: 2 },
    { kind: 'quantity-label', pattern: /상품\s*수량/, score: 1 },
    { kind: 'seller-link', pattern: /^\s*\[?[^\n\]]+\s이동\s*\]?(?:\(\S*\))?\s*$/m, score: 1 },
    { kind: 'seller-subtotal', pattern: /^\s*(?:판매자|업체)?\s*소계/m, score: 1 },
    // 실제 복사본의 업체 소계 표제와 수량 버튼 문구.
    { kind: 'cart-subtotal', pattern: /에서\s*담은\s*장바구니\s*상품\s*소계/, score: 3 },
    { kind: 'stepper', pattern: /상품\s*수\s*1\s*증가\s*상품\s*수\s*1\s*감소/, score: 2 },
  ],
  iscreammall: [
    { kind: 'domain', pattern: host('i-?scream(?:mall|edu)?\\.(?:co\\.kr|com|net)'), score: 5 },
    { kind: 'brand', pattern: /아이스크림\s?(?:몰|에듀)/, score: 3 },
    { kind: 'quantity-suffix', pattern: /\/\s*\d+\s*개\s*$/m, score: 1 },
    // 실제 복사본의 업체 블록 합계 줄과 담은 일시.
    { kind: 'block-total', pattern: /총\s*상품\s*금액[^\n]*배송비[^\n]*총\s*결제\s*예상\s*금액/, score: 3 },
    { kind: 'cart-date', pattern: /담은\s*일시\s*[:：]/, score: 2 },
  ],
  elevenst: [
    { kind: 'domain', pattern: host('11st\\.co\\.kr'), score: 5 },
    { kind: 'brand', pattern: /11\s?번가|십일번가|쇼킹딜/, score: 3 },
    { kind: 'coupon-change', pattern: /쿠폰\s*변경/, score: 2 },
    // 실제 복사본은 '스토어 주문합계', 합성 형식은 '업체 주문합계'.
    { kind: 'seller-total', pattern: /(?:업체|스토어)\s*주문\s*합계/, score: 3 },
    { kind: 'store-wish', pattern: /\S\s*스토어\s*찜하기/, score: 2 },
    { kind: 'discount-price', pattern: /할인\s*모음가/, score: 2 },
    { kind: 'delete-button', pattern: /^\s*상품\s*삭제\s*$/m, score: 1 },
  ],
  yes24: [
    { kind: 'domain', pattern: host('yes24\\.com'), score: 5 },
    // 실제 복사본에는 'YES24'가 없고 'YES포인트'만 있다.
    { kind: 'brand', pattern: /YES\s?24|예스\s?24|YES\s?포인트/i, score: 3 },
    { kind: 'stepper', pattern: /수량\s*감소\s*수량\s*증가/, score: 3 },
    { kind: 'later-order', pattern: /나중에\s*주문/, score: 1 },
  ],
};

// 다른 쇼핑몰임이 명확한 경우 미지원으로 안내한다.
const unsupportedMarkers: RegExp[] = [
  host('auction\\.co\\.kr'), host('ssg\\.com'),
  host('smartstore\\.naver\\.com'), host('shopping\\.naver\\.com'), host('lotteon\\.com'),
  host('interpark\\.com'), host('danawa\\.com'), host('s2b\\.kr'),
];

// 겹치는 구간(예: 도메인과 그 안의 브랜드명)은 하나의 신호로 센다.
function independentSignals(evidence: Evidence[]): number {
  let count = 0;
  let end = -1;
  for (const item of [...evidence].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (item.start >= end) { count++; end = item.end; } else end = Math.max(end, item.end);
  }
  return count;
}

export function detectShop(input: NormalizedInput): Detection {
  const text = input.text;
  const candidates: Detection['candidates'] = [];

  for (const shop of Object.keys(rules) as Shop[]) {
    let score = 0;
    const evidence: Evidence[] = [];
    for (const rule of rules[shop]) {
      const match = rule.pattern.exec(text);
      if (!match || match[0].length === 0) continue;
      score += rule.score;
      const span = input.sourceSpan(match.index, match.index + match[0].length);
      evidence.push({ start: span.start, end: span.end, kind: `${shop}:${rule.kind}` });
    }
    if (score > 0) candidates.push({ shop, score, evidence });
  }
  candidates.sort((a, b) => b.score - a.score);

  const [top, second] = candidates;
  if (!top || top.score < STRONG_SCORE) {
    const unsupported = unsupportedMarkers.some((pattern) => pattern.test(text));
    return { status: unsupported ? 'unsupported' : 'uncertain', shop: null, candidates };
  }
  // 강한 근거가 둘 이상이고, 격차가 크지 않거나 둘째 후보가 서로 다른 근거 둘 이상이면 혼합 입력이다.
  // 도메인 링크 하나만 섞인 경우는 지금의 Detection 계약으로 알릴 수 없어 detected로 둔다.
  if (second && second.score >= STRONG_SCORE
    && (second.score * 2 >= top.score || independentSignals(second.evidence) >= 2)) {
    return { status: 'mixed', shop: null, candidates };
  }
  return { status: 'detected', shop: top.shop, candidates };
}
