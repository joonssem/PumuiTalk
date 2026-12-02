import { assemble, amountsIn, lineEvidence, parseLink, parseShipping, splitLines, toWon } from './cartCommon.ts';
import type { Draft, Line, Section, ShippingObservation } from './cartCommon.ts';
import type { ShopParser, Warning } from './types.ts';
import { productIdFromUrl } from './product-id.ts';

// 실제 복사본(2026-11) 형식: '[도서] 제목' → '정가 판매가 (N% 할인) YES포인트' → 수량 숫자 줄 → '수량감소수량증가'
// → '변경 줄합계' → 도착 예정·버튼 줄. 수량 버튼 줄에 숫자가 없고 '[분류] 제목' 줄이 있으면 이 형식으로 읽는다.
const REAL_TITLE = /^\[([^\]\n]{1,12})\]\s*(\S.*)$/;
const REAL_STEPPER = /^수량\s*감소\s*수량\s*증가$/;
const REAL_PRICE = /^(\d{1,3}(?:,\d{3})+|\d+)\s*원(?:\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원)?(?:\s*\(\s*\d+\s*%\s*할인\s*\))?/;
const REAL_QUANTITY = /^\d{1,4}$/;
const REAL_TOTAL = /^변경\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원/;
const REAL_PRICE_SUMMARY = /YES\s*포인트|%\s*할인/i;

// 합계까지 복사하면 판매자 구역마다 '업체배송 : …' 머리줄, '배송비안내 : …', 품목, '… 상품 총 금액 : …' 합계가 온다.
// 첫 구역(예스24배송)은 머리줄이 없다.
const VENDOR_HEADER = /^업체배송\s*:\s*(.+?)\s*판매자\s*상품\s*더보기$/;
const SECTION_TOTAL = /^(.*?)\s*상품\s*총\s*금액\s*:\s*([\d,]+)\s*원\s*\(\s*\+\s*배송비\s*([\d,]+)\s*원\s*\)/;
const SHIPPING_NOTE = /^배송비\s*안내\s*:\s*(.+)$/;
const NOTE_THRESHOLD = /([\d,]+)\s*원\s*이상.*무료\s*배송.*\(\s*배송비\s*([\d,]+)\s*원\s*\)/;
const OPTION = /^선택\s*사항\s*:\s*(.*?)\s*옵션\s*변경$/;
const UNAVAILABLE = /^(?:절판|품절|일시\s*품절|판매\s*중지)$/;

type ShippingNote = { free: boolean; threshold: number | null; fee: number | null };

function readNote(text: string): ShippingNote {
  const match = NOTE_THRESHOLD.exec(text);
  return { free: /^무료$/.test(text), threshold: match ? toWon(match[1]) : null, fee: match ? toWon(match[2]) : null };
}

/** 구역 합계와 배송비 안내로 정한 배송 정보. 확정은 하지 않는다. */
function sectionShipping(
  count: number, merchandise: number | null, fee: number | null, note: ShippingNote | null, evidence: ShippingObservation['evidence'],
): ShippingObservation {
  const bundle = count > 1;
  if (note !== null && note.threshold !== null) return { type: 'conditional', fee: note.fee, threshold: note.threshold, bundle, evidence };
  if (fee !== null && fee > 0) return { type: 'paid', fee, threshold: null, bundle, evidence };
  // 체크를 모두 해제한 구역의 0원은 무료배송이라는 뜻이 아니다. 안내가 '무료'일 때만 무료로 본다.
  const unchecked = merchandise === 0 && fee === 0;
  if (fee === 0 && (!unchecked || note?.free)) return { type: 'free', fee: 0, threshold: null, bundle: false, evidence };
  return { type: 'unknown', fee: null, threshold: null, bundle, evidence };
}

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

function parseRealLayout(input: Parameters<ShopParser['parse']>[0], lines: Line[]): { sections: Section[]; warnings: Warning[] } {
  const sections: Section[] = [];
  const newSection = (seller: string | null): Section => ({ seller, drafts: [], subtotal: null });
  let section = newSection(null);
  let note: ShippingNote | null = null;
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
        draft.warnings.push({ code: 'price', message: `판매가 ${saleUnit.toLocaleString('ko-KR')}원 × 수량 ${quantity}개가 표시 합계 ${lineTotal.toLocaleString('ko-KR')}원과 다릅니다. 금액을 확인해 주세요.` });
      }
      section.drafts.push(draft);
    }
    draft = null; quantity = null; originalUnit = null; saleUnit = null; lineTotal = null;
  };
  // 합계가 없는 구역은 배송비를 알 수 없으므로 한 번에 확인하는 묶음 하나로 둔다(2026-11-25 결정).
  const closeWithoutTotal = () => {
    if (section.drafts.length === 0) return;
    const shipping: ShippingObservation = {
      type: 'unknown', fee: null, threshold: null, bundle: true,
      evidence: { ...section.drafts[0].evidence[0], kind: 'shipping' },
    };
    for (const each of section.drafts) each.shipping = shipping;
    sections.push(section);
  };
  for (const [index, line] of lines.entries()) {
    const t = line.text;
    const header = VENDOR_HEADER.exec(t);
    if (header) {
      flush();
      closeWithoutTotal();
      section = newSection(header[1]);
      note = null;
      continue;
    }
    const noteLine = SHIPPING_NOTE.exec(t);
    if (noteLine) { note = readNote(noteLine[1].trim()); continue; }
    const sum = SECTION_TOTAL.exec(t);
    if (sum) {
      flush();
      const name = sum[1].trim();
      section.seller = /^업체배송\s*\((.+)\)$/.exec(name)?.[1] ?? (name || section.seller);
      const merchandise = toWon(sum[2]);
      const fee = toWon(sum[3]);
      const evidence = lineEvidence(input, line, 'seller-subtotal');
      // 합계 줄에는 결제금액이 없어 상품금액과 배송비의 합으로 둔다.
      const payable = merchandise !== null && fee !== null ? merchandise + fee : null;
      section.subtotal = { merchandise, discount: null, shipping: fee, payable, evidence };
      const shipping = sectionShipping(section.drafts.length, merchandise, fee, note, evidence);
      for (const each of section.drafts) { each.seller = section.seller; each.shipping = shipping; }
      sections.push(section);
      section = newSection(null);
      note = null;
      continue;
    }
    const option = OPTION.exec(t);
    if (option && draft) {
      const current: Draft = draft;
      current.option = /옵션\s*없음$/.test(option[1]) ? null : option[1] || null;
      current.evidence.push(lineEvidence(input, line, 'option'));
      continue;
    }
    if (UNAVAILABLE.test(t) && draft) { (draft as Draft).unavailable = t; continue; }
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
  closeWithoutTotal();
  return { sections, warnings };
}

// 수량 컨트롤을 품목 확정 근거로 사용한다.
export const yes24Parser: ShopParser = {
  shop: 'yes24',
  parse(input, context) {
    const lines = splitLines(input.text);
    if (isRealLayout(lines)) {
      const real = parseRealLayout(input, lines);
      const result = assemble('yes24', 'yes24-0.6.0', real.sections, context);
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
      seller: null, productName: name, productId: productIdFromUrl('yes24', url ?? null),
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
