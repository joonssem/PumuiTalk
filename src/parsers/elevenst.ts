import {
  assemble, lineEvidence, parseLink, parseShipping, readSubtotalBlock, splitLines, toWon,
} from './cartCommon.ts';
import type { Draft, Section, ShippingObservation } from './cartCommon.ts';
import type { Evidence, NormalizedInput, ShopParser, Warning } from './types.ts';

export const ELEVENST_PARSER_VERSION = 'elevenst-0.1.0';

// 합성 입력으로 가정한 형식이며 실제 원본 확인 후 보정한다. docs/parser-specifications/gmarket-elevenst.md 참고.
const DELETE_LINE = /^상품\s*삭제$/;
const COUPON_LINE = /^(?:(\d[\d,]*)\s*)?쿠폰\s*변경/;
const PRICE_LABEL = /^(할인\s*모음가|판매가)\s*[:]?\s*$/;
const PRICE_VALUE = /^(\d{1,3}(?:,\d{3})+|\d+)\s*원$/;
const SUBTOTAL_LINE = /^(?:업체|스토어)\s*주문\s*합계/;
// 실제 복사본 형식: 'OO스토어 찜하기OO' 줄이 업체와 첫 상품의 시작이고,
// '장바구니에서 상품 삭제하기'가 상품의 끝이다. 같은 업체의 다음 상품은 그 뒤 첫 일반 줄부터 시작한다.
const STORE_LINE = /^(.+?)\s*스토어\s*찜하기\s*(.*)$/;
const ITEM_END = /^장바구니에서\s*상품\s*삭제하기$/;
// 상품 끝과 다음 상품 사이에 오는 안내 줄. 상품명으로 쓰지 않는다.
const STORE_NOISE = /쿠폰\s*받기|쿠폰이\s*더\s*있어요|^도움말$|^할인\s*내역|^상품\s*추가하기$/;
// 실제 복사본의 배송비는 '배송비' 줄 다음 줄에 금액이 오고, 무료 조건과 묶음 안내가 별도 줄이다.
const SHIPPING_LABEL = /^배송비$/;
const SHIPPING_VALUE = /^(?:(?:\d{1,3}(?:,\d{3})+|\d+)\s*원|무료(?:\s*배송)?)$/;
const ITEM_THRESHOLD = /^이\s*상품\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원\s*이상\s*무료/;
const BUNDLE_LINE = /^(\d+)\s*개\s*상품\s*함께\s*주문\s*시\s*묶음\s*배송비\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원$/;
// 라벨 뒤에 공백이나 콜론이 있어야 업체 줄이다. 상품명 "업체용 ..."을 업체로 오인하지 않기 위해서다.
const SELLER_LINE = /^(?:판매자|업체)(?:\s*[:：]\s*|\s+)(.+)$/;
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

// 실제 복사본은 묶음 안내가 없어도 같은 업체의 같은 배송비를 한 번만 부과한다(2026-11-25 사용자 확인).
// 업체 소계의 배송비가 품목별 배송비의 합이면 따로 부과한 것으로 둔다.
// 묶음 안내가 이미 있거나 배송비·무료 조건이 섞인 업체는 묶지 않고, 같은 값이 반복되면 확인하게 한다.
function bundleSameShipping(section: Section) {
  const separate = section.drafts.filter((d) => d.shipping && !d.shipping.bundle && (d.shipping.fee ?? 0) > 0);
  if (separate.length < 2) return;
  const key = (d: Draft) => `${d.shipping?.fee}/${d.shipping?.threshold}`;
  const explicit = section.drafts.some((d) => d.shipping?.bundle);
  if (!explicit && separate.every((d) => key(d) === key(separate[0]))) {
    const first = separate[0].shipping as ShippingObservation;
    if (section.subtotal?.shipping === (first.fee as number) * separate.length) return;
    const shared: ShippingObservation = { ...first, type: 'bundle', bundle: true };
    for (const draft of separate) draft.shipping = shared;
    return;
  }
  // 명시된 묶음 밖의 상품은 따로 부과되므로(실제 복사본의 소계로 확인) 알리지 않는다.
  if (explicit) return;
  for (const draft of separate) {
    const count = separate.filter((d) => key(d) === key(draft)).length;
    if (count < 2) continue;
    const fee = draft.shipping?.fee as number;
    draft.warnings.push({
      code: 'shipping', evidence: draft.shipping?.evidence,
      message: `같은 판매업체의 상품 ${count}개에 배송비 ${fee.toLocaleString('ko-KR')}원이 각각 표시됐습니다. `
        + '묶음 배송이면 한 번만 부과될 수 있으니 확인해 주세요.',
    });
  }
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
    let awaitingItem = false;
    let draftStart: Evidence | null = null;
    let storeLayout = false;
    const dropped: Warning[] = [];

    const flushDraft = () => {
      if (draft && draft.productName) {
        // 실제 복사본의 금액은 수량을 합친 금액이다(2026-11-25 사용자 확인).
        if (storeLayout) draft.priceBasis = 'total';
        if (draft.quantity === null && pendingQuantity !== null) draft.quantity = pendingQuantity;
        if (draft.quantity !== null && !draft.unit) draft.unit = '개';
        if (draft.original !== null && draft.payable !== null && draft.original < draft.payable) {
          draft.warnings.push({ code: 'price', message: '할인모음가가 판매가보다 큽니다. 금액을 확인해 주세요.' });
        }
        if (draft.seller === null) {
          draft.warnings.push({ code: 'boundary', message: '판매업체 줄을 찾지 못했습니다.' });
        }
        section.drafts.push(draft);
      } else if (draft) {
        // 이름 없이 버려지는 행은 조용히 사라지지 않도록 경고한다.
        dropped.push({
          code: 'boundary', message: '상품명을 읽지 못해 이 행을 제외했습니다. 입력 범위를 확인해 주세요.',
          ...(draftStart ? { evidence: draftStart } : {}),
        });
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
        awaitingItem = false;
        flushDraft();
        const { subtotal, endIndex } = readSubtotalBlock(input, lines, i);
        section.subtotal = subtotal;
        i = endIndex - 1;
        sections.push(section);
        section = { seller: null, drafts: [], subtotal: null };
        continue;
      }
      const store = STORE_LINE.exec(text);
      if (store) {
        storeLayout = true;
        skipping = false;
        awaitingItem = false;
        const seller = store[2].trim() || store[1].trim();
        startSection(seller);
        draft = newDraft(seller);
        draftStart = lineEvidence(input, line, 'seller');
        continue;
      }
      if (ITEM_END.test(text)) {
        flushDraft();
        awaitingItem = true;
        continue;
      }
      // 묶음 안내는 바로 앞 N개 상품을 한 배송비로 묶는다.
      const bundle = BUNDLE_LINE.exec(text);
      if (bundle && !skipping) {
        flushDraft();
        const members: Draft[] = section.drafts.slice(-Number(bundle[1]));
        const shared: ShippingObservation = {
          type: 'bundle', fee: toWon(bundle[2]), bundle: true, evidence: lineEvidence(input, line, 'shipping'),
          threshold: members.find((member) => member.shipping?.threshold != null)?.shipping?.threshold ?? null,
        };
        for (const member of members) member.shipping = shared;
        continue;
      }
      if (awaitingItem && !draft && !skipping) {
        if (STORE_NOISE.test(text)) continue;
        awaitingItem = false;
        draft = newDraft(section.seller);
        draftStart = lineEvidence(input, line, 'product-name');
      }
      // 상품 삭제 바로 뒤의 첫 일반 줄은 업체·광고·배송 표현으로 시작해도 상품명이다.
      if (draft && !(draft as Draft).productName && !skipping && !DELETE_LINE.test(text)
        && !COUPON_LINE.test(text) && !DISCOUNT_PRICE.test(text) && !SALE_PRICE.test(text)) {
        const link = parseLink(text);
        const target = draft as Draft;
        target.productName = (link ? link.label : text).trim();
        target.productUrl = link?.url ?? null;
        target.productId = productIdOf(target.productUrl);
        target.evidence.push(lineEvidence(input, line, 'product-name'));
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
        draftStart = lineEvidence(input, line, 'product-name');
        continue;
      }
      if (!draft) continue;
      const current: Draft = draft;

      const coupon = COUPON_LINE.exec(text);
      if (coupon) {
        const quantity = coupon[1] ? toWon(coupon[1]) : pendingQuantity;
        if (quantity !== null && quantity > 0) {
          current.quantity = quantity;
          if (coupon[1]) current.evidence.push(lineEvidence(input, line, 'quantity'));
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
      const priceLabel = PRICE_LABEL.exec(text);
      const nextPrice = priceLabel ? PRICE_VALUE.exec(lines[i + 1]?.text ?? '') : null;
      const priceText = nextPrice ? `${text} ${lines[++i].text}` : text;
      const discount = DISCOUNT_PRICE.exec(priceText);
      const sale = SALE_PRICE.exec(priceText);
      if (discount || sale) {
        if (discount) current.payable = toWon(discount[1]);
        if (sale) {
          if (current.payable === null) current.payable = toWon(sale[1]);
          else current.original = toWon(sale[1]);
        }
        current.evidence.push(lineEvidence(input, line, 'price'));
        continue;
      }
      if (storeLayout && SHIPPING_LABEL.test(text)) {
        const next = lines[i + 1];
        if (next && SHIPPING_VALUE.test(next.text) && !current.shipping) {
          current.shipping = parseShipping(input, { text: `배송비 ${next.text}`, start: line.start, end: next.end });
          i++;
        }
        continue;
      }
      const threshold = ITEM_THRESHOLD.exec(text);
      if (threshold && current.shipping) {
        current.shipping = { ...current.shipping, type: 'conditional', threshold: toWon(threshold[1]) };
        continue;
      }
      const shipping = parseShipping(input, line);
      if (shipping) {
        if (!current.shipping) current.shipping = shipping;
        continue;
      }
      // 같은 블록에서 반복되는 상품명 등 해석되지 않은 줄은 무시한다.
    }
    flushDraft();
    if (section.drafts.length > 0 || section.subtotal) sections.push(section);
    if (storeLayout) for (const each of sections) bundleSameShipping(each);
    const result = assemble('elevenst', ELEVENST_PARSER_VERSION, sections, context);
    result.warnings.push(...dropped);
    return result;
  },
};
