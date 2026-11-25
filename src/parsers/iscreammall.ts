import { assemble, amountsIn, lineEvidence, parseLink, parseShipping, parseSubtotalText, readSubtotalBlock, splitLines, toWon } from './cartCommon.ts';
import type { Draft, Line, Section, ShippingObservation } from './cartCommon.ts';
import type { NormalizedInput, ShopParser } from './types.ts';

// 실제 복사본(2026-11) 형식: 업체명 → 'N원 이상 무료배송' → 상품명 → 제조사 → 상품명 → '옵션 / N개' → 줄합계
// → (합배송 상품, 담은 일시, 버튼) … → '총 상품 금액 X원 + 배송비 Y원 = 총 결제 예상금액 Z원'으로 업체 블록이 끝난다.
const BLOCK_TOTAL = /^총\s*상품\s*금액.*배송비.*총\s*결제\s*예상\s*금액/;
const THRESHOLD = /(\d{1,3}(?:,\d{3})+|\d+)\s*원\s*이상\s*무료\s*배송/;
const QUANTITY = /^(.*?)\s*\/\s*(\d+)\s*개$/;
const AMOUNT = /^(\d{1,3}(?:,\d{3})+|\d+)\s*원$/;

function parseRealLayout(input: NormalizedInput, lines: Line[]): Section[] {
  const sections: Section[] = [];
  let block: Line[] = [];
  for (const line of lines) {
    if (!BLOCK_TOTAL.test(line.text)) { block.push(line); continue; }
    const totalEvidence = lineEvidence(input, line, 'seller-subtotal');
    const parsed = parseSubtotalText(line.text);
    const section: Section = { seller: block[0]?.text ?? null, drafts: [], subtotal: { ...parsed, evidence: totalEvidence } };
    const thresholdLine = block.find((l) => THRESHOLD.test(l.text));
    const threshold = thresholdLine ? toWon((THRESHOLD.exec(thresholdLine.text) as RegExpExecArray)[1]) : null;
    for (let i = 1; i < block.length; i++) {
      const q = QUANTITY.exec(block[i].text);
      if (!q) continue;
      const nameLine = block[i - 1];
      const n = toWon(q[2]);
      const option = q[1].trim();
      const amount = block[i + 1] && AMOUNT.exec(block[i + 1].text);
      const draft: Draft = {
        seller: section.seller, productName: nameLine.text, productId: null, productUrl: null,
        option: option === '' || option === '단일상품' ? null : option,
        quantity: n && n > 0 ? n : null, unit: '개', original: null, payable: amount ? toWon(amount[1]) : null,
        priceBasis: 'total', shipping: null,
        evidence: [lineEvidence(input, nameLine, 'product-name'), lineEvidence(input, block[i], 'quantity')], warnings: [],
      };
      if (amount) draft.evidence.push(lineEvidence(input, block[i + 1], 'price'));
      section.drafts.push(draft);
    }
    // 블록 합계의 배송비와 무료 조건을 블록 품목의 배송 정보로 쓴다. 무료 조건이 있으면 0원은 조건 충족 결과이므로
    // 조건 미충족 시 금액은 알 수 없는 것으로 둔다. 확정은 하지 않는다.
    // 합계가 모두 0원인 업체는 장바구니에서 체크를 해제한 것이라, 무료 조건이 없으면 0원 배송비를 읽지 않는다.
    const unchecked = parsed.merchandise === 0 && parsed.payable === 0;
    const fee = unchecked && threshold === null ? null : parsed.shipping;
    if (fee !== null && section.drafts.length > 0) {
      const observation: ShippingObservation = threshold !== null
        ? { type: 'conditional', fee: fee > 0 ? fee : null, threshold, bundle: section.drafts.length > 1, evidence: totalEvidence }
        : { type: fee === 0 ? 'free' : 'paid', fee, threshold: null, bundle: fee > 0 && section.drafts.length > 1, evidence: totalEvidence };
      for (const draft of section.drafts) draft.shipping = observation;
    }
    sections.push(section);
    block = [];
  }
  return sections;
}

export const iscreammallParser: ShopParser = {
  shop: 'iscreammall',
  parse(input, context) {
    const lines = splitLines(input.text);
    if (lines.some((l) => BLOCK_TOTAL.test(l.text))) {
      return assemble('iscreammall', 'iscreammall-0.2.0', parseRealLayout(input, lines), context);
    }
    const sections: Section[] = [];
    let section: Section = { seller: null, drafts: [], subtotal: null };
    let draft: Draft | null = null;
    const flush = () => { if (draft) section.drafts.push(draft); draft = null; };
    const close = () => { flush(); if (section.drafts.length || section.subtotal) sections.push(section); };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const t = line.text;
      const seller = /^(?:판매업체|판매자|업체)\s*[:：]\s*(.+)$/.exec(t);
      if (seller) { close(); section = { seller: seller[1], drafts: [], subtotal: null }; continue; }
      if (/^(?:업체\s*(?:합계|소계)|결제예상금액)/.test(t)) {
        flush();
        const block = readSubtotalBlock(input, lines, i);
        // 공통 소계 도우미는 '결제예상금액'을 인식하지 않으므로 라벨만 보정한다.
        const match = /결제\s*예상\s*금액\s*[:：]?\s*([\d,]+)\s*원/.exec(t);
        if (match) block.subtotal.payable = toWon(match[1]);
        section.subtotal = block.subtotal; i = block.endIndex - 1; close();
        section = { seller: null, drafts: [], subtotal: null }; continue;
      }
      const link = parseLink(t);
      let detail = false;
      if (link) {
        try { const u = new URL(link.url); detail = /(^|\.)iscreammall\.co\.kr$/i.test(u.hostname) && /(?:goods|product|item)/i.test(u.pathname) && /(?:view|detail|goods|product|item)/i.test(u.pathname); } catch { /* 잘못된 URL */ }
      }
      if (link && detail) {
        flush();
        draft = { seller: section.seller, productName: link.label, productId: null, productUrl: link.url, option: null, quantity: null, unit: null, original: null, payable: null, priceBasis: 'total', shipping: null, evidence: [lineEvidence(input, line, 'product-name')], warnings: [] };
        continue;
      }
      if (!draft) continue;
      const current: Draft = draft;
      const q = /\/\s*(\d+)\s*개\s*$/.exec(t);
      if (q) {
        const n = toWon(q[1]); current.quantity = n && n > 0 ? n : null; current.unit = '개';
        const option = t.slice(0, q.index).replace(/^(?:선택\s*)?옵션\s*[:：]?\s*/, '').trim();
        if (option && option !== current.productName) current.option = option;
        current.evidence.push(lineEvidence(input, line, 'quantity')); continue;
      }
      const option = /^(?:선택\s*)?옵션\s*[:：]\s*(.+)$/.exec(t);
      if (option) { current.option = option[1]; current.evidence.push(lineEvidence(input, line, 'option')); continue; }
      const shipping = parseShipping(input, line);
      if (shipping) { current.shipping = shipping; continue; }
      if (/금액|가격|판매가/.test(t)) { const a = amountsIn(t); if (a.length) { current.payable = a[a.length - 1].value; current.evidence.push(lineEvidence(input, line, 'price')); } }
    }
    close(); return assemble('iscreammall', 'iscreammall-0.1.0', sections, context);
  },
};
