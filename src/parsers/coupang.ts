import { assemble, lineEvidence, parseSubtotalText, splitLines, toWon } from './cartCommon.ts';
import type { Draft, Section, ShippingObservation } from './cartCommon.ts';
import type { ShopParser } from './types.ts';

// 실제 복사본(2026-12-09) 형식: '로켓배송 상품'·'판매자배송 상품' 구역 → 상품명 → '옵션: …' → '삭제' → 안내 문구
// → (정상가 → 할인율) → 현재가 → '원' → (단위당 가격, 쿠폰) → 수량.
// 판매자배송은 '상품가격…+배송비…', '=주문금액…'으로 판매자 묶음이 끝난다. 판매자 이름과 체크 상태는 없다.
const HEADER = /^(?:로켓\S*|판매자\s*배송)\s*상품$/;
const OPTION = /^옵션\s*[:：]\s*(.*)$/;
const NUMBER = /^(?:\d{1,3}(?:,\d{3})+|\d+)$/;
const SUBTOTAL = /^상품\s*가격\s*[\d,]+\s*원/;
// '품절임박'은 살 수 있는 상품이다.
const SOLD_OUT = /^(?:일시\s*)?품절(?:\s*상품|되었습니다\.?|입니다\.?)?$/;
const COUPON = /^([\d,]+원)\s*쿠폰\s*할인\s*적용됨$/;

export const coupangParser: ShopParser = {
  shop: 'coupang',
  parse(input, context) {
    const lines = splitLines(input.text);
    const sections: Section[] = [];
    const minimums: { amount: number; section: Section }[] = [];
    let section: Section = { seller: null, drafts: [], subtotal: null };
    let shipping: ShippingObservation | null = null;
    const start = () => { section = { seller: null, drafts: [], subtotal: null }; sections.push(section); };
    start();

    /** '삭제' 줄이 가리키는 상품명 줄. '삭제' 줄이 아니면 null. */
    const nameIndex = (index: number): number | null => {
      if (lines[index].text !== '삭제') return null;
      const at = index > 0 && OPTION.test(lines[index - 1].text) ? index - 2 : index - 1;
      return at >= 0 ? at : null;
    };
    const boundary = (index: number) => HEADER.test(lines[index].text) || SUBTOTAL.test(lines[index].text)
      // 다음 상품의 '삭제'는 상품명 뒤 1~2줄에 온다.
      || [index + 1, index + 2].some(next => next < lines.length && nameIndex(next) === index);

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      if (HEADER.test(line.text)) {
        start();
        shipping = null;
        const notice = lines[index + 1];
        if (notice && /^무료\s*배송(?:\s|$)/.test(notice.text)) {
          shipping = { type: 'free', fee: 0, threshold: null, bundle: false, evidence: lineEvidence(input, notice, 'shipping') };
          // '19,800원 이상 주문 가능'은 무료 조건이 아니라 최소 주문 금액이다.
          const minimum = /([\d,]+)\s*원\s*이상\s*주문\s*가능/.exec(notice.text);
          const amount = minimum ? toWon(minimum[1]) : null;
          if (amount !== null) minimums.push({ amount, section });
        }
        continue;
      }
      if (SUBTOTAL.test(line.text)) {
        const next = lines[index + 1];
        const last = next && /^=\s*주문\s*금액/.test(next.text) ? next : line;
        const text = (last === line ? line.text : `${line.text} ${last.text}`).replace(/상품\s*가격/, '상품금액');
        const span = input.sourceSpan(line.start, last.end);
        section.subtotal = { ...parseSubtotalText(text), evidence: { ...span, kind: 'seller-subtotal' } };
        start();
        continue;
      }
      const nameAt = nameIndex(index);
      if (nameAt === null) continue;
      let end = index + 1;
      while (end < lines.length && !boundary(end)) end++;
      const block = lines.slice(index + 1, end);
      const option = OPTION.exec(lines[index - 1].text);
      const priceAt = block.findIndex((entry, i) => NUMBER.test(entry.text) && block[i + 1]?.text === '원');
      const payable = priceAt >= 0 ? toWon(block[priceAt].text) : null;
      const coupon = block.map(entry => COUPON.exec(entry.text)).find(match => match !== null);
      const couponAmount = coupon ? toWon(coupon[1].replace('원', '')) : null;
      const quantityLine = priceAt >= 0 ? block.slice(priceAt + 2).find(entry => /^\d+$/.test(entry.text)) : undefined;
      const quantity = quantityLine ? toWon(quantityLine.text) : null;
      const draft: Draft = {
        seller: null, productName: lines[nameAt].text, productId: null, productUrl: null,
        option: option?.[1].trim() || null, quantity: quantity !== null && quantity > 0 ? quantity : null, unit: '개',
        // 정상가는 쿠폰 전 금액이 아니다. 현재가에 쿠폰 할인액을 더한 값만 적용 전 금액으로 둔다.
        original: payable !== null && couponAmount !== null ? payable + couponAmount : null, payable,
        // 수량 2개 이상인 실제 복사본이 없어 단가인지 총액인지 판매자 소계로만 판정한다.
        priceBasis: 'ambiguous', shipping,
        evidence: [lineEvidence(input, lines[nameAt], 'product-name'),
          ...(priceAt >= 0 ? [lineEvidence(input, block[priceAt], 'price')] : []),
          ...(quantityLine ? [lineEvidence(input, quantityLine, 'quantity')] : [])],
        warnings: [],
        ...(block.some(entry => SOLD_OUT.test(entry.text)) ? { unavailable: '품절' } : {}),
      };
      if (coupon) draft.warnings.push({ code: 'price', message: `${coupon[1]} 쿠폰이 적용된 상품입니다. 쿠폰 적용 전 금액과 결제 금액이 다를 수 있습니다.` });
      section.drafts.push(draft);
      index = end - 1;
    }

    const result = assemble('coupang', 'coupang-0.1.0', sections.filter(entry => entry.drafts.length > 0 || entry.subtotal), context);
    for (const item of result.items) {
      if (item.shippingType === 'unknown') item.warnings.push({ code: 'shipping', message: '배송비와 배송 묶음을 읽지 못했습니다. 무료배송으로 보지 않고 직접 확인해 주세요.' });
    }
    for (const { amount, section: target } of minimums) {
      const buyable = target.drafts.filter(draft => !draft.unavailable);
      // 복수 수량은 총액을 모르므로 부족하다고 단정하지 않는다.
      if (buyable.length === 0 || buyable.some(draft => draft.payable === null || draft.quantity !== 1)) continue;
      const sum = buyable.reduce((total, draft) => total + (draft.payable as number), 0);
      if (sum < amount) result.warnings.push({ code: 'shipping', message: `로켓배송 상품은 ${amount.toLocaleString('ko-KR')}원 이상 주문할 수 있는데 합계가 ${sum.toLocaleString('ko-KR')}원입니다.` });
    }
    if (result.items.length > 0) result.warnings.push({ code: 'selection', message: '쿠팡 복사본에는 체크 상태가 없어 품절 외 품목을 선택 상태로 가져왔습니다. 요청할 품목을 확인해 주세요.' });
    return result;
  },
};
