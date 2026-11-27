import { assemble, lineEvidence, splitLines, toWon } from './cartCommon.ts';
import type { Draft, Line, Section, ShippingObservation } from './cartCommon.ts';
import type { ShopParser } from './types.ts';

const DELIVERY = /^(쓱 주간배송|택배배송)(?:상품전체선택)?$/;
const NUMBER = /^(?:\d{1,3}(?:,\d{3})+|\d+)\s*원?$/;
const recommendation = (text: string) => /^배송비를 절약해보세요|^배송비SAVE추천상품전체보기/.test(text);

function valueAfter(lines: Line[], label: RegExp): { value: number; line: Line } | null {
  for (let index = 0; index < lines.length; index++) {
    const match = label.exec(lines[index].text);
    if (!match) continue;
    const valueLine = match[1]?.trim() ? { ...lines[index], text: match[1].trim() } : lines[index + 1];
    if (!valueLine || !NUMBER.test(valueLine.text)) return null;
    const value = toWon(valueLine.text.replace(/\s*원$/, ''));
    return value === null ? null : { value, line: valueLine };
  }
  return null;
}

export const emartParser: ShopParser = {
  shop: 'emart',
  parse(input, context) {
    const lines = splitLines(input.text);
    const sections: Section[] = [];
    let delivery: string | null = null;
    let weekly: Section | null = null;
    let thresholdLine: Line | null = null;
    let skipping = false;
    let soldOutCount = 0;
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const deliveryMatch = DELIVERY.exec(line.text);
      if (deliveryMatch) {
        const changed = delivery !== deliveryMatch[1] || skipping;
        delivery = deliveryMatch[1]; skipping = false;
        if (changed) { weekly = null; thresholdLine = null; }
        continue;
      }
      if (recommendation(line.text)) { skipping = true; continue; }
      if (skipping) continue;
      if (delivery === '쓱 주간배송' && /^\d+(?:,\d{3})*(?:만)?원 이상 무료배송$/.test(line.text)) {
        thresholdLine = line; continue;
      }
      if (line.text !== '상품선택') continue;
      let end = index + 1;
      while (end < lines.length && lines[end].text !== '상품선택' && !DELIVERY.test(lines[end].text) && !recommendation(lines[end].text)) end++;
      const block = lines.slice(index + 1, end);
      index = end - 1;
      const action = block.findIndex(entry => /^계속 담아두기\s*상품 삭제$/.test(entry.text));
      const nameLine = block[0];
      if (!nameLine) continue;
      const unavailable = /품절$/.test(nameLine.text) || block.some(entry => entry.text === '입고알림');
      if (unavailable) { soldOutCount++; continue; }
      const seller = action === 2 ? block[1].text : null;
      const payable = valueAfter(block, /^판매가격\s*[:：]?\s*(.*)$/);
      const quantityValue = valueAfter(block, /^현재수량\s*[:：]?\s*(.*)$/);
      const quantity = quantityValue && quantityValue.value > 0 ? quantityValue.value : null;
      const optionLine = block.find(entry => /^옵션\s*[:：]/.test(entry.text));
      let shipping: ShippingObservation | null = null;
      if (delivery === '쓱 주간배송' && thresholdLine) {
        const match = /^(\d+(?:,\d{3})*)(만)?원/.exec(thresholdLine.text)!;
        const base = toWon(match[1]);
        const threshold = base === null ? null : base * (match[2] ? 10000 : 1);
        shipping = { type: 'conditional', fee: null, threshold: threshold !== null && Number.isSafeInteger(threshold) ? threshold : null,
          bundle: true, evidence: lineEvidence(input, thresholdLine, 'shipping') };
      } else {
        // 괄호 안의 배송 설명만 읽는다. 바로구매 다음의 0원은 배송비 근거가 아니다.
        const shippingLine = block.find(entry => /^\(\s*(?:무료배송|배송비\s*[\d,]+원|[\d,]+(?:만)?원 이상 무료배송)\s*\)$/.test(entry.text));
        if (shippingLine) {
          const text = shippingLine.text;
          const condition = /([\d,]+)(만)?원 이상 무료배송/.exec(text);
          const paid = /배송비\s*([\d,]+)원/.exec(text);
          const base = condition ? toWon(condition[1]) : null;
          const threshold = base === null ? null : base * (condition?.[2] ? 10000 : 1);
          shipping = { type: condition ? 'conditional' : paid ? 'paid' : 'free', fee: paid ? toWon(paid[1]) : condition ? null : 0,
            threshold: threshold !== null && Number.isSafeInteger(threshold) ? threshold : null, bundle: false,
            evidence: lineEvidence(input, shippingLine, 'shipping') };
        }
      }
      const draft: Draft = {
        seller, productName: nameLine.text.replace(/품절$/, '').trim(), productId: null, productUrl: null,
        option: optionLine ? optionLine.text.replace(/^옵션\s*[:：]\s*/, '') : null,
        quantity, unit: '개', original: null, payable: payable?.value ?? null, priceBasis: 'total', shipping,
        evidence: [lineEvidence(input, nameLine, 'product-name'),
          ...(payable ? [lineEvidence(input, payable.line, 'price')] : []),
          ...(quantityValue ? [lineEvidence(input, quantityValue.line, 'quantity')] : [])],
        warnings: [],
      };
      if (shipping === null) draft.warnings.push({ code: 'shipping', message: '배송비와 배송 묶음을 읽지 못했습니다. 무료배송으로 보지 않고 직접 확인해 주세요.' });
      if (delivery === '쓱 주간배송' && shipping?.bundle) {
        if (!weekly) { weekly = { seller: null, drafts: [], subtotal: null }; sections.push(weekly); }
        weekly.drafts.push(draft);
      } else sections.push({ seller, drafts: [draft], subtotal: null });
    }
    const result = assemble('emart', 'emart-0.1.1', sections, context);
    if (soldOutCount > 0) result.warnings.push({ code: 'selection', message: `품절 상품 ${soldOutCount}개를 분석 목록에서 제외했습니다.` });
    if (result.items.length > 0) result.warnings.push({ code: 'selection', message: '이마트몰 복사본에는 체크 상태와 결제 합계가 없어 품절 외 품목을 선택 상태로 가져왔습니다. 요청할 품목과 금액을 확인해 주세요.' });
    return result;
  },
};
