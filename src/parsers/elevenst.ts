import {
  assemble, lineEvidence, parseLink, parseShipping, readSubtotalBlock, splitLines, toWon,
} from './cartCommon.ts';
import type { Draft, Section } from './cartCommon.ts';
import type { NormalizedInput, ShopParser } from './types.ts';

export const ELEVENST_PARSER_VERSION = 'elevenst-0.1.0';

// 합성 입력으로 가정한 형식이며 실제 원본 확인 후 보정한다. docs/parser-specifications/gmarket-elevenst.md 참고.
const DELETE_LINE = /^상품\s*삭제$/;
const COUPON_LINE = /^쿠폰\s*변경/;
const SUBTOTAL_LINE = /^업체\s*주문\s*합계/;
const SELLER_LINE = /^(?:판매자|업체)\s*[:：]?\s*(.+)$/;
const ADVERTISEMENT = /^(?:광고|AD|스폰서|파워\s*광고|추천\s*상품|함께\s*본\s*상품|이런\s*상품)(?:\s|$)/;
const OPTION_LINE = /^(?:선택\s*)?옵션(?:\s*정보)?\s*[:：]?\s*(.+)$/;
const QUANTITY_LABEL = /^수량\s*[:：]?\s*(\d+)\s*(개|[^\d\s]*)$/;
const PLAIN_NUMBER = /^\d{1,4}$/;
const DISCOUNT_PRICE = /할인\s*모음가\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원/;
const SALE_PRICE = /판매가\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원/;

function productIdOf(url: string | null): string | null {
  if (!url) return null;
  return /\/products\/(\d+)/i.exec(url)?.[1] ?? /[?&](?:prdNo|productNo)=(\d+)/i.exec(url)?.[1] ?? null;
}

function newDraft(seller: string | null): Draft {
  return {
    seller, productName: '', productId: null, productUrl: null, option: null, quantity: null,
    unit: null, original: null, payable: null, priceBasis: 'ambiguous', shipping: null,
    evidence: [], warnings: [],
  };
}

export const elevenstParser: ShopParser = {
  shop: 'elevenst',
  parse(input: NormalizedInput, context) {
    const lines = splitLines(input.text);
    const sections: Section[] = [];
    let section: Section = { seller: null, drafts: [], subtotal: null };
    let draft: Draft | null = null;
    let pendingQuantity: number | null = null;
    let skipping = false;

    const flushDraft = () => {
      if (draft && draft.productName) {
        if (draft.quantity === null && pendingQuantity !== null) draft.quantity = pendingQuantity;
        if (draft.quantity !== null && !draft.unit) draft.unit = '개';
        if (draft.original !== null && draft.payable !== null && draft.original < draft.payable) {
          draft.warnings.push({ code: 'price', message: '할인모음가가 판매가보다 큽니다. 금액을 확인해 주세요.' });
        }
        if (draft.seller === null) {
          draft.warnings.push({ code: 'boundary', message: '판매업체 줄을 찾지 못했습니다.' });
        }
        section.drafts.push(draft);
      }
      draft = null;
      pendingQuantity = null;
    };
    const startSection = (seller: string | null) => {
      flushDraft();
      if (section.drafts.length > 0 || section.subtotal) sections.push(section);
      section = { seller, drafts: [], subtotal: null };
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const text = line.text;

      if (SUBTOTAL_LINE.test(text)) {
        skipping = false;
        flushDraft();
        const { subtotal, endIndex } = readSubtotalBlock(input, lines, i);
        section.subtotal = subtotal;
        i = endIndex - 1;
        sections.push(section);
        section = { seller: null, drafts: [], subtotal: null };
        continue;
      }
      const seller = SELLER_LINE.exec(text);
      if (seller) {
        skipping = false;
        startSection(seller[1].trim());
        continue;
      }
      if (ADVERTISEMENT.test(text) && text.length <= 20) {
        // 광고·추천 영역은 다음 업체 줄까지 제외한다.
        flushDraft();
        skipping = true;
        continue;
      }
      if (skipping) continue;

      if (DELETE_LINE.test(text)) {
        flushDraft();
        draft = newDraft(section.seller);
        continue;
      }
      if (!draft) continue;
      const current: Draft = draft;

      if (COUPON_LINE.test(text)) {
        // 쿠폰변경 바로 앞의 수량을 읽는다.
        if (pendingQuantity !== null && pendingQuantity > 0) {
          current.quantity = pendingQuantity;
          current.unit = '개';
        }
        continue;
      }
      const option = OPTION_LINE.exec(text);
      if (option) {
        current.option = /^(?:없음|-)$/.test(option[1]) ? null : option[1];
        current.evidence.push(lineEvidence(input, line, 'option'));
        continue;
      }
      const labeled = QUANTITY_LABEL.exec(text);
      if (labeled) {
        pendingQuantity = toWon(labeled[1]);
        current.evidence.push(lineEvidence(input, line, 'quantity'));
        continue;
      }
      if (PLAIN_NUMBER.test(text)) {
        pendingQuantity = Number(text);
        current.evidence.push(lineEvidence(input, line, 'quantity'));
        continue;
      }
      const discount = DISCOUNT_PRICE.exec(text);
      const sale = SALE_PRICE.exec(text);
      if (discount || sale) {
        if (discount) current.payable = toWon(discount[1]);
        if (sale) {
          if (current.payable === null) current.payable = toWon(sale[1]);
          else current.original = toWon(sale[1]);
        }
        current.evidence.push(lineEvidence(input, line, 'price'));
        continue;
      }
      const shipping = parseShipping(input, line);
      if (shipping) {
        if (!current.shipping) current.shipping = shipping;
        continue;
      }
      if (!current.productName) {
        // 상품명 첫 줄. 같은 블록에서 반복되는 상품명은 아래 분기 없이 무시된다.
        const link = parseLink(text);
        current.productName = (link ? link.label : text).trim();
        current.productUrl = link?.url ?? null;
        current.productId = productIdOf(current.productUrl);
        current.evidence.push(lineEvidence(input, line, 'product-name'));
      }
    }
    flushDraft();
    if (section.drafts.length > 0 || section.subtotal) sections.push(section);
    return assemble('elevenst', ELEVENST_PARSER_VERSION, sections, context);
  },
};
