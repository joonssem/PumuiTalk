import {
  amountsIn, assemble, lineEvidence, parseLink, parseShipping, readSubtotalBlock, splitLines,
  toWon,
} from './cartCommon.ts';
import type { Draft, Line, Section } from './cartCommon.ts';
import type { Evidence, NormalizedInput, ShopParser, Warning } from './types.ts';

export const GMARKET_PARSER_VERSION = 'gmarket-0.1.0';

// 합성 입력으로 가정한 형식이며 실제 원본 확인 후 보정한다. docs/parser-specifications/gmarket-elevenst.md 참고.
// 실제 복사본은 '(주)OO으로 이동'처럼 조사 '으로'가 붙는다. 업체명에서는 뺀다.
const SELLER_LINE = /^(?:\[(.+?)\s*이동\]\(\S*\)|\[(.+?)\s*이동\]|(.+?)(?:으로)?\s+이동)$/;
const RECOMMENDATION = /^(?:추천\s*상품|함께\s*(?:본|구매)|이런\s*상품|인기\s*상품|최근\s*본|광고|AD)(?:\s|$)/;
const DETAIL_LINE = /^구매할\s*상품\s*상세\s*정보$/;
const PRODUCT_LINE = /^상품명\s*[:：]?\s*(.*)$/;
const OPTION_LINE = /^옵션\s*선택\s*정보\s*[:：]?\s*(.*)$/;
const QUANTITY_LINE = /^상품\s*수량\s*[:：]?\s*(\d[\d,]*)\s*([^\d\s]*)/;
const QUANTITY_LABEL = /^상품\s*수량\s*[:]?\s*$/;
const QUANTITY_VALUE = /^(\d[\d,]*)\s*(개|권|세트|팩|박스)?$/;
const PRICE_LABEL = /^상품\s*금액\s*:\s*/;
const SUBTOTAL_LINE = /^(?:(?:판매자|업체)?\s*소계(?:\s|$|:)|.+에서\s*담은\s*장바구니\s*상품\s*소계$)/;
const AMOUNT_ONLY = /^(?:(?:\d{1,3}(?:,\d{3})+|\d+)\s*원\s*){1,2}$/;
const EXTRA_LINE = /^추가\s*구성\s*정보$/;
/** 옵션·추가구성 값 뒤에 와서 값 읽기를 끝내는 줄. */
const OPTION_END = /^(?:구매할\s*상품|상품\s*수량|상품\s*삭제|판매\s*종료|행사\s*정보|쿠폰|배송비|옵션\s*선택\s*정보|추가\s*구성\s*정보)/;
const MAX_OPTION_LINES = 6;
const SOLD_OUT_LINE = /^판매\s*종료/;
const ROW_END = /상품\s*삭제$/;
/** '같은 상품 중 배송비 포함 최저가!'는 다른 판매처 광고이며 이 행의 배송비가 아니다. */
const SHIPPING_AD = /배송비\s*포함/;

function appendOption(draft: Draft, value: string): void {
  draft.option = draft.option ? `${draft.option} / ${value}` : value;
}

function productIdOf(url: string | null): string | null {
  if (!url) return null;
  return /goodscode=(\d+)/i.exec(url)?.[1] ?? /\/item\/(\d+)/i.exec(url)?.[1] ?? null;
}

function newDraft(seller: string | null): Draft {
  return {
    seller, productName: '', productId: null, productUrl: null, option: null, quantity: null,
    unit: null, original: null, payable: null, priceBasis: 'total', shipping: null,
    evidence: [], warnings: [],
  };
}

export const gmarketParser: ShopParser = {
  shop: 'gmarket',
  parse(input: NormalizedInput, context) {
    const lines = splitLines(input.text);
    const sections: Section[] = [];
    let section: Section = { seller: null, drafts: [], subtotal: null };
    let draft: Draft | null = null;
    let skipping = false;
    let awaiting: 'name' | 'option' | 'extra' | null = null;
    // 지금 기다리는 옵션·추가구성에서 이미 읽은 줄 수.
    let collected = 0;
    let draftStart: Evidence | null = null;
    const dropped: Warning[] = [];
    // 실제 복사본 형식('상품 금액 :…원상품 삭제')으로 끝난 행.
    const deleteClosed = new Set<Draft>();

    const flushDraft = () => {
      if (draft && draft.productName) {
        if (draft.payable === null) {
          draft.warnings.push({ code: 'price', message: '금액 줄을 찾지 못했습니다.' });
        }
        if (draft.seller === null) {
          draft.warnings.push({ code: 'boundary', message: '판매업체 이동 링크를 찾지 못했습니다.' });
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
      awaiting = null;
    };
    const startSection = (seller: string | null) => {
      flushDraft();
      if (section.drafts.length > 0 || section.subtotal) sections.push(section);
      section = { seller, drafts: [], subtotal: null };
    };
    const setName = (text: string, line: Line) => {
      const link = parseLink(text);
      const target = draft as Draft;
      target.productName = (link ? link.label : text).trim();
      target.productUrl = link?.url ?? null;
      target.productId = productIdOf(target.productUrl);
      target.evidence.push(lineEvidence(input, line, 'product-name'));
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const text = line.text;

      // 상품명·옵션 값을 기다리는 줄은 업체·추천 판정보다 먼저 값으로 읽는다.
      if (draft && awaiting && !skipping) {
        const structural = PRODUCT_LINE.test(text) || SUBTOTAL_LINE.test(text)
          || (awaiting !== 'name' && (QUANTITY_LINE.test(text) || QUANTITY_LABEL.test(text) || PRICE_LABEL.test(text)
            || AMOUNT_ONLY.test(text) || OPTION_END.test(text)))
          // 첫 값은 업체 이동 문구와 닮아도 값으로 읽고, 이어지는 줄은 업체 줄에서 멈춘다.
          || (awaiting !== 'name' && collected > 0 && (SELLER_LINE.test(text) || collected >= MAX_OPTION_LINES));
        if (!structural) {
          if (awaiting === 'name') {
            setName(text, line);
            awaiting = null;
          } else {
            appendOption(draft, awaiting === 'extra' && collected === 0 ? `추가구성: ${text}` : text);
            draft.evidence.push(lineEvidence(input, line, 'option'));
            collected++;
          }
          continue;
        }
        awaiting = null;
      }

      const sellerMatch = SELLER_LINE.exec(text);
      if (sellerMatch && !PRODUCT_LINE.test(text) && !OPTION_LINE.test(text)) {
        skipping = false;
        startSection((sellerMatch[1] ?? sellerMatch[2] ?? sellerMatch[3]).trim());
        continue;
      }
      if (RECOMMENDATION.test(text) && text.length <= 20) {
        // 추천·광고 영역은 다음 판매업체 이동 링크까지 제외한다.
        flushDraft();
        skipping = true;
        continue;
      }
      if (skipping) continue;

      if (SUBTOTAL_LINE.test(text)) {
        flushDraft();
        const { subtotal, endIndex } = readSubtotalBlock(input, lines, i);
        section.subtotal = subtotal;
        i = endIndex - 1;
        sections.push(section);
        section = { seller: null, drafts: [], subtotal: null };
        continue;
      }

      // 같은 상품의 다른 옵션은 '상품명' 없이 '구매할 상품 상세 정보' → 옵션·수량으로 이어진다.
      if (DETAIL_LINE.test(text) && draft && deleteClosed.has(draft)) {
        const next = lines[i + 1]?.text ?? '';
        if (OPTION_LINE.test(next) || EXTRA_LINE.test(next) || QUANTITY_LABEL.test(next) || QUANTITY_LINE.test(next)) {
          const previous: Draft = draft;
          flushDraft();
          draftStart = lineEvidence(input, line, 'product-name');
          draft = {
            ...newDraft(section.seller), productName: previous.productName, productUrl: previous.productUrl,
            productId: previous.productId, evidence: [draftStart],
          };
          continue;
        }
      }

      const product = PRODUCT_LINE.exec(text);
      if (product) {
        flushDraft();
        draft = newDraft(section.seller);
        draftStart = lineEvidence(input, line, 'product-name');
        if (product[1]) setName(product[1], line); else awaiting = 'name';
        continue;
      }
      if (!draft) continue;
      const current: Draft = draft;

      // 할인 상품은 '상품 삭제'가 금액 줄과 떨어져 온다. 어느 쪽이든 행이 끝난 것으로 본다.
      if (ROW_END.test(text)) deleteClosed.add(current);
      if (SOLD_OUT_LINE.test(text)) {
        current.unavailable = '판매 종료';
        continue;
      }
      if (EXTRA_LINE.test(text)) {
        awaiting = 'extra';
        collected = 0;
        continue;
      }

      const option = OPTION_LINE.exec(text);
      if (option) {
        if (option[1]) {
          if (!/^(?:없음|-)$/.test(option[1])) appendOption(current, option[1]);
          current.evidence.push(lineEvidence(input, line, 'option'));
        } else {
          awaiting = 'option';
          collected = 0;
        }
        continue;
      }
      const separateQuantity = QUANTITY_LABEL.test(text) ? QUANTITY_VALUE.exec(lines[i + 1]?.text ?? '') : null;
      const quantity = separateQuantity ?? QUANTITY_LINE.exec(text);
      if (quantity) {
        const value = toWon(quantity[1]);
        if (value !== null && value > 0) {
          current.quantity = value;
          current.unit = quantity[2] || '개';
          current.evidence.push(lineEvidence(input, separateQuantity ? lines[++i] : line, 'quantity'));
        }
        continue;
      }
      if (PRICE_LABEL.test(text) || AMOUNT_ONLY.test(text)) {
        const amountText = text.replace(PRICE_LABEL, '').split('상품 삭제', 1)[0];
        const amounts = amountsIn(amountText).map((a) => a.value);
        const next = lines[i + 1];
        const discount = PRICE_LABEL.test(text) && amounts.length === 1 && next && AMOUNT_ONLY.test(next.text) ? amountsIn(next.text) : [];
        if (discount.length === 1) {
          amounts.push(discount[0].value);
          current.evidence.push(lineEvidence(input, lines[++i], 'price'));
        }
        if (!amounts.length) continue;
        if (current.payable !== null) {
          current.warnings.push({ code: 'price', message: '금액 줄이 반복되어 처음 값을 사용했습니다.' });
          continue;
        }
        // 한 번이면 현재 표시 금액, 두 번이면 할인 전·후 표시 금액 후보.
        if (amounts.length === 2) {
          current.original = amounts[0];
          current.payable = amounts[1];
        } else {
          current.payable = amounts[0];
        }
        current.evidence.push(lineEvidence(input, line, 'price'));
        continue;
      }
      const shipping = SHIPPING_AD.test(text) ? null : parseShipping(input, line);
      if (shipping && !current.shipping) {
        // 실제 복사본은 품목마다 '상품 금액 :…원상품 삭제' 줄로 끝나고, 같은 배송 묶음의 마지막 품목 뒤에
        // 배송비 줄을 한 번만 둔다. 이 형식일 때만 같은 업체에서 배송 표시가 없던 바로 앞 품목들을 같은 묶음으로 본다.
        // 그 밖의 형식은 연결하지 않고 묶음 일부 표시 경고로 남긴다.
        const earlier: Draft[] = [];
        if (deleteClosed.has(current)) {
          for (let k = section.drafts.length - 1; k >= 0 && !section.drafts[k].shipping && deleteClosed.has(section.drafts[k]); k--) {
            earlier.unshift(section.drafts[k]);
          }
        }
        const shared = earlier.length > 0 ? { ...shipping, bundle: true } : shipping;
        current.shipping = shared;
        for (const previous of earlier) previous.shipping = shared;
      }
    }
    flushDraft();
    if (section.drafts.length > 0 || section.subtotal) sections.push(section);

    const result = assemble('gmarket', GMARKET_PARSER_VERSION, sections, context);
    result.warnings.push(...dropped);
    return result;
  },
};
