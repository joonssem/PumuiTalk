import { assemble, amountsIn, lineEvidence, parseLink, parseShipping, splitLines, toWon } from './cartCommon.ts';
import type { Draft, Line, Section, ShippingObservation } from './cartCommon.ts';
import type { ShopParser, Warning } from './types.ts';

// 실제 복사본(2026-11) 형식: '[도서] 제목' → '정가 판매가 (N% 할인) YES포인트' → 수량 숫자 줄 → '수량감소수량증가'
// → '변경 줄합계' → 도착 예정·버튼 줄. 수량 버튼 줄에 숫자가 없고 '[분류] 제목' 줄이 있으면 이 형식으로 읽는다.
const REAL_TITLE = /^\[([^\]\n]{1,12})\]\s*(\S.*)$/;
const REAL_STEPPER = /^수량\s*감소\s*수량\s*증가$/;
const REAL_PRICE = /^(\d{1,3}(?:,\d{3})+|\d+)\s*원(?:\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원)?(?:\s*\(\s*\d+\s*%\s*할인\s*\))?/;
const REAL_QUANTITY = /^\d{1,4}$/;
const REAL_TOTAL = /^변경\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원/;
const REAL_PRICE_SUMMARY = /YES\s*포인트|%\s*할인/i;

const isPriceSummary = (text: string) => REAL_PRICE.test(text) && REAL_PRICE_SUMMARY.test(text);

// 상품명 줄: '[분류] 제목', 또는 분류 표시가 없는 세트 상품처럼 바로 다음이 가격 요약 줄인 줄.
function realTitle(lines: Line[], index: number): string | null {
  const text = lines[index].text;
  if (parseLink(text)) return null;
  const tagged = REAL_TITLE.exec(text);
  if (tagged) return tagged[2].trim();
  return !REAL_PRICE.test(text) && isPriceSummary(lines[index + 1]?.text ?? '') ? text : null;
}

function isRealLayout(lines: Line[]): boolean {
  return lines.some((l) => REAL_STEPPER.test(l.text)) && lines.some((_, i) => realTitle(lines, i) !== null);
}

function parseRealLayout(input: Parameters<ShopParser['parse']>[0], lines: Line[]): { section: Section; warnings: Warning[] } {
  const section: Section = { seller: null, drafts: [], subtotal: null };
  const warnings: Warning[] = [];
  let draft: Draft | null = null;
  let quantity: number | null = null;
  let originalUnit: number | null = null;
  let saleUnit: number | null = null;
  let lineTotal: number | null = null;
  const flush = () => {
    if (draft) {
      draft.quantity = quantity;
      draft.unit = '개';
      if (lineTotal !== null) draft.payable = lineTotal;
      else if (saleUnit !== null && quantity !== null) draft.payable = saleUnit * quantity;
      if (originalUnit !== null && quantity !== null) draft.original = originalUnit * quantity;
      if (lineTotal !== null && saleUnit !== null && quantity !== null && saleUnit * quantity !== lineTotal) {
        draft.warnings.push({ code: 'price', message: `판매가 ${saleUnit}원 × 수량 ${quantity}개가 표시 합계 ${lineTotal}원과 다릅니다. 금액을 확인해 주세요.` });
      }
      section.drafts.push(draft);
    }
    draft = null; quantity = null; originalUnit = null; saleUnit = null; lineTotal = null;
  };
  for (const [index, line] of lines.entries()) {
    const t = line.text;
    const title = realTitle(lines, index);
    if (title !== null) {
      flush();
      draft = {
        seller: null, productName: title, productId: null, productUrl: null, option: null, quantity: null,
        unit: null, original: null, payable: null, priceBasis: 'total', shipping: null,
        evidence: [lineEvidence(input, line, 'product-name')], warnings: [],
      };
      continue;
    }
    const total = REAL_TOTAL.exec(t);
    // 상품명이 없는데 합계 줄이 나오면(앞이 잘린 복사 등) 앞 품목에 덮어쓰지 않고 알린다.
    if (total && (!draft || lineTotal !== null)) {
      warnings.push({
        code: 'boundary', evidence: lineEvidence(input, line, 'price'),
        message: `상품명을 읽지 못한 행(합계 ${total[1]}원)을 제외했습니다. 첫 상품명부터 복사했는지 확인해 주세요.`,
      });
      continue;
    }
    if (!draft) continue;
    const current: Draft = draft;
    if (total) { lineTotal = toWon(total[1]); current.evidence.push(lineEvidence(input, line, 'price')); continue; }
    const price = saleUnit === null ? REAL_PRICE.exec(t) : null;
    if (price) {
      if (price[2]) { originalUnit = toWon(price[1]); saleUnit = toWon(price[2]); } else saleUnit = toWon(price[1]);
      current.evidence.push(lineEvidence(input, line, 'price'));
      continue;
    }
    if (REAL_QUANTITY.test(t) && quantity === null) {
      const n = Number(t);
      quantity = n > 0 ? n : null;
      current.evidence.push(lineEvidence(input, line, 'quantity'));
    }
    // 도착 예정, 소득공제, 버튼 줄은 품목 값이 아니다.
  }
  flush();
  // 실제 복사본에는 배송비 표시가 없다. 전체를 한 번에 확인하도록 배송비 미확인 묶음 하나로 둔다(2026-11-25 결정).
  if (section.drafts.length > 0) {
    const shipping: ShippingObservation = {
      type: 'unknown', fee: null, threshold: null, bundle: true,
      evidence: { ...section.drafts[0].evidence[0], kind: 'shipping' },
    };
    for (const each of section.drafts) each.shipping = shipping;
  }
  return { section, warnings };
}

// 수량 컨트롤을 품목 확정 근거로 사용한다.
export const yes24Parser: ShopParser = {
  shop: 'yes24',
  parse(input, context) {
    const lines = splitLines(input.text);
    if (isRealLayout(lines)) {
      const real = parseRealLayout(input, lines);
      const result = assemble('yes24', 'yes24-0.5.0', [real.section], context);
      result.warnings.push(...real.warnings);
      return result;
    }
    const section: Section = { seller: null, drafts: [], subtotal: null };
    let draft: Draft | null = null;
    let anchored = false;
    let originalUnit: number | null = null;
    let saleUnit: number | null = null;
    let pending: Line[] = [];
    const warnings: Warning[] = [];
    const isQuantity = (t: string) => /수량\s*감소\s*\d*\s*수량\s*증가/.test(t);
    const isMetadata = (t: string) => /^(?:정가|판매가|할인가|포인트|변경|배송비|무료\s*배송|묶음\s*배송)\b/.test(t)
      || /^(?:정가|판매가|할인가|포인트|변경|배송비|무료\s*배송|묶음\s*배송)\s*[:：\d]/.test(t);
    const makeDraft = (name: string, line: Line, url: string | null): Draft => ({
      seller: null, productName: name, productId: url ? /\/goods\/(\d+)/i.exec(url)?.[1] ?? null : null,
      productUrl: url, option: null, quantity: null, unit: null, original: null, payable: null,
      priceBasis: 'total', shipping: null, evidence: [lineEvidence(input, line, 'product-name')], warnings: [],
    });
    const readPrice = (current: Draft, line: Line) => {
      const t = line.text;
      if (/포인트/.test(t)) return;
      const amounts = amountsIn(t);
      if (/정가/.test(t) && amounts.length) originalUnit = amounts[0].value;
      else if (/판매가|할인가/.test(t) && amounts.length) saleUnit = amounts[0].value;
      else if (/변경/.test(t) && amounts.length) current.payable = amounts[amounts.length - 1].value;
      else { const ship = parseShipping(input, line); if (ship) current.shipping = ship; return; }
      current.evidence.push(lineEvidence(input, line, 'price'));
    };
    const flush = () => {
      if (draft && anchored) {
        if (draft.quantity && originalUnit !== null && Number.isSafeInteger(originalUnit * draft.quantity)) draft.original = originalUnit * draft.quantity;
        if (draft.payable === null && draft.quantity && saleUnit !== null && Number.isSafeInteger(saleUnit * draft.quantity)) draft.payable = saleUnit * draft.quantity;
        section.drafts.push(draft);
      }
      draft = null; anchored = false; originalUnit = null; saleUnit = null;
    };
    for (const line of lines) {
      const t = line.text;
      const link = parseLink(t);
      if (link) {
        let detail = false;
        try { const u = new URL(link.url); detail = /(^|\.)yes24\.com$/i.test(u.hostname) && /\/product\/goods\//i.test(u.pathname); } catch { /* 잘못된 URL */ }
        if (detail) {
          flush(); pending = []; draft = makeDraft(link.label, line, link.url); continue;
        }
      }
      if (draft && anchored && !isQuantity(t) && !isMetadata(t)) {
        flush(); pending = [line]; continue;
      }
      if (!draft && !isQuantity(t)) { pending.push(line); continue; }
      if (!draft && isQuantity(t)) {
        const candidates = pending.filter(l => !isMetadata(l.text) && !parseLink(l.text));
        if (candidates.length !== 1 || !candidates[0].text.replace(/^\[도서\]\s*/, '').trim()) {
          warnings.push({ code: 'boundary', message: '상품명이 없거나 후보가 여러 개여서 품목을 구분하지 못했습니다.', evidence: lineEvidence(input, line, 'quantity') });
          pending = []; continue;
        }
        const nameLine = candidates[0];
        draft = makeDraft(nameLine.text.replace(/^\[도서\]\s*/, '').trim(), nameLine, null);
        for (const previous of pending) if (previous !== nameLine) readPrice(draft, previous);
        pending = [];
      }
      if (!draft) continue;
      const current: Draft = draft;
      if (isQuantity(t)) {
        anchored = true;
        const q = /수량\s*감소\s*(\d+)?\s*수량\s*증가\s*(\d+)?/.exec(t);
        const n = q && (q[1] || q[2]) ? toWon((q[1] || q[2]) as string) : null;
        current.quantity = n && n > 0 ? n : null; current.unit = '개'; current.evidence.push(lineEvidence(input, line, 'quantity')); continue;
      }
      readPrice(current, line);
    }
    flush();
    const result = assemble('yes24', 'yes24-0.2.0', [section], context);
    result.warnings.push(...warnings);
    return result;
  },
};
