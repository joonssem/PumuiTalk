// G마켓·11번가 파서가 공유하는 줄 분할, 금액·배송 해석, 업체 단위 조립 도우미.
import type {
  Evidence, NormalizedInput, ParseResult, PurchaseItem, SellerSubtotal, ShippingGroup,
  ShippingType, Shop, Warning,
} from './types.ts';

export interface Line { text: string; start: number; end: number }

/** 빈 줄을 제외하고 양끝 공백을 줄여 정규화 텍스트 기준 위치와 함께 반환한다. */
export function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let offset = 0;
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim();
    if (trimmed) {
      const start = offset + raw.length - raw.trimStart().length;
      lines.push({ text: trimmed, start, end: start + trimmed.length });
    }
    offset += raw.length + 1;
  }
  return lines;
}

export function toWon(digits: string): number | null {
  const value = Number(digits.replace(/,/g, ''));
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

const AMOUNT = /(\d{1,3}(?:,\d{3})+|\d+)\s*원/g;

export function amountsIn(text: string): { value: number; index: number; end: number }[] {
  const found: { value: number; index: number; end: number }[] = [];
  for (const match of text.matchAll(AMOUNT)) {
    const value = toWon(match[1]);
    if (value !== null) found.push({ value, index: match.index, end: match.index + match[0].length });
  }
  return found;
}

export function parseLink(text: string): { label: string; url: string } | null {
  const match = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/.exec(text);
  return match ? { label: match[1].trim(), url: match[2] } : null;
}

export function lineEvidence(input: NormalizedInput, line: Line, kind: string): Evidence {
  const span = input.sourceSpan(line.start, line.end);
  return { start: span.start, end: span.end, kind };
}

export interface ShippingObservation {
  type: ShippingType;
  fee: number | null;
  threshold: number | null;
  bundle: boolean;
  evidence: Evidence;
}

export function parseShipping(input: NormalizedInput, line: Line): ShippingObservation | null {
  const text = line.text;
  if (!/배송비|무료\s*배송|묶음\s*배송/.test(text)) return null;
  const bundle = /묶음/.test(text);
  const thresholdMatch = /(\d{1,3}(?:,\d{3})+|\d+)\s*원\s*이상[^\n]*?무료/.exec(text);
  const threshold = thresholdMatch ? toWon(thresholdMatch[1]) : null;
  const rest = thresholdMatch
    ? `${text.slice(0, thresholdMatch.index)} ${text.slice(thresholdMatch.index + thresholdMatch[0].length)}`
    : text;
  const amounts = amountsIn(rest);
  let fee: number | null = amounts.length > 0 ? amounts[0].value : null;
  if (fee === null && threshold === null && /무료/.test(rest)) fee = 0;
  const type: ShippingType = bundle ? 'bundle'
    : threshold !== null ? 'conditional'
    : fee === 0 ? 'free'
    : fee !== null ? 'paid' : 'unknown';
  return { type, fee, threshold, bundle, evidence: lineEvidence(input, line, 'shipping') };
}

export interface ParsedSubtotal {
  merchandise: number | null;
  discount: number | null;
  shipping: number | null;
  payable: number | null;
}
export interface SubtotalObservation extends ParsedSubtotal { evidence: Evidence }

const SUBTOTAL_LABEL = new RegExp(
  '(상품\\s*금액|할인\\s*금액|배송비|결제\\s*예[정상]\\s*금액|결제\\s*금액|주문\\s*합계|주문\\s*금액|총\\s*합계|합계)'
  + '\\s*[:：]?\\s*(?:[-−]\\s*)?(?:(무료)|(\\d{1,3}(?:,\\d{3})+|\\d+)\\s*원)', 'g');

export function parseSubtotalText(text: string): ParsedSubtotal {
  const result: ParsedSubtotal = { merchandise: null, discount: null, shipping: null, payable: null };
  // G마켓 실제 복사본은 배송비 라벨 대신 '묶음배송비 적용 중'을 쓴다.
  for (const match of text.replace(/묶음\s*배송비\s*적용\s*중/g, '배송비').matchAll(SUBTOTAL_LABEL)) {
    const label = match[1].replace(/\s+/g, '');
    const value = match[2] ? 0 : toWon(match[3]);
    const key = label === '상품금액' ? 'merchandise'
      : label === '할인금액' ? 'discount'
      : label === '배송비' ? 'shipping' : 'payable';
    if (result[key] === null) result[key] = value;
  }
  return result;
}

const SUBTOTAL_CONTINUATION = /^(?:묶음\s*배송비|상품\s*금액|(?:차감액\s*)?할인\s*금액|배송비|결제\s*(?:예[정상]\s*)?금액|주문\s*(?:합계|금액)|총\s*합계|합계|[-−+]?\s*[\d,]+\s*원|무료)/;

/** 소계 표식 줄과 이어지는 라벨·값 줄을 묶어 해석한다. endIndex는 다음에 처리할 줄이다. */
export function readSubtotalBlock(input: NormalizedInput, lines: Line[], index: number):
  { subtotal: SubtotalObservation; endIndex: number } {
  let end = index + 1;
  while (end < lines.length && SUBTOTAL_CONTINUATION.test(lines[end].text)) end++;
  const block = lines.slice(index, end);
  const parsed = parseSubtotalText(block.map((line) => line.text).join(' '));
  const span = input.sourceSpan(block[0].start, block[block.length - 1].end);
  return {
    subtotal: { ...parsed, evidence: { start: span.start, end: span.end, kind: 'seller-subtotal' } },
    endIndex: end,
  };
}

/** 파서가 읽은 한 행의 중간 표현. 금액은 표시된 값 그대로 보관한다. */
export interface Draft {
  seller: string | null;
  productName: string;
  productId: string | null;
  productUrl: string | null;
  option: string | null;
  quantity: number | null;
  unit: string | null;
  /** 할인 전 표시 금액. */
  original: number | null;
  /** 현재 결제 기준 표시 금액. */
  payable: number | null;
  /** total: 라인 총액으로 확정, ambiguous: 단가인지 총액인지 소계로 판정 필요. */
  priceBasis: 'total' | 'ambiguous';
  shipping: ShippingObservation | null;
  evidence: Evidence[];
  warnings: Warning[];
  /** '절판'처럼 살 수 없다고 표시된 상태. 품목은 남기되 선택을 해제하고 합계 대조에서 뺀다. */
  unavailable?: string;
}

export interface Section {
  seller: string | null;
  drafts: Draft[];
  subtotal: SubtotalObservation | null;
}

type Mode = 'total' | 'unit' | 'unknown';

function ambiguousQuantity(draft: Draft): boolean {
  return draft.priceBasis === 'ambiguous' && (draft.quantity ?? 1) > 1 && draft.payable !== null;
}

function sumDisplayed(drafts: Draft[], field: 'payable' | 'original', mode: Mode): number | null {
  let sum = 0;
  for (const draft of drafts) {
    const value = field === 'original' ? (draft.original ?? draft.payable) : draft.payable;
    if (value === null) return null;
    sum += mode === 'unit' && ambiguousQuantity(draft) ? value * (draft.quantity as number) : value;
  }
  return Number.isSafeInteger(sum) ? sum : null;
}

/** 복수 수량의 표시 금액이 총액인지 단가인지 업체 소계와의 일치로 판정한다. */
function decideMode(section: Section): Mode {
  if (!section.drafts.some(ambiguousQuantity)) return 'total';
  const target = section.subtotal?.merchandise ?? null;
  if (target === null) return 'unknown';
  const fits = (mode: Mode) => (['payable', 'original'] as const)
    .some((field) => sumDisplayed(section.drafts, field, mode) === target);
  let asTotal = fits('total');
  let asUnit = fits('unit');
  if (!asTotal && !asUnit) {
    // 소계가 선택된 일부 행만 대표하면 부분 집합의 합으로 해석 방식을 판정한다.
    const fitsSubset = (mode: Mode) => (['payable', 'original'] as const).some((field) => {
      const values: number[] = [];
      for (const draft of section.drafts) {
        const value = field === 'original' ? (draft.original ?? draft.payable) : draft.payable;
        if (value === null) return false;
        values.push(mode === 'unit' && ambiguousQuantity(draft) ? value * (draft.quantity as number) : value);
      }
      return subsetMatches(values, target);
    });
    asTotal = fitsSubset('total');
    asUnit = fitsSubset('unit');
  }
  return asTotal === asUnit ? 'unknown' : asTotal ? 'total' : 'unit';
}

interface Priced {
  basis: Mode;
  fields: Pick<PurchaseItem, 'originalUnitPrice' | 'discountedUnitPrice' | 'displayedOriginalAmount'
    | 'displayedPayableAmount' | 'discountAmount' | 'calculatedAmount' | 'priceSource'>;
  total: number | null;
  originalTotal: number | null;
  warnings: Warning[];
}

/** 상품금액 소계가 할인 전 값인 형식에서 할인액을 뺀 금액. 할인 표시가 없으면 null. */
function netMerchandise(sub: SubtotalObservation): number | null {
  return sub.merchandise !== null && sub.discount !== null && sub.discount > 0 ? sub.merchandise - sub.discount : null;
}

/** 총액이 수량으로 나누어떨어지지 않을 때의 품목 경고. 예상단가 기준을 바꾸면 도메인이 다시 판단한다. */
export const NON_DIVISIBLE_MESSAGE = '표시 금액이 수량으로 나누어떨어지지 않아 총액을 보존하고 단가는 확인이 필요합니다.';

function price(draft: Draft, mode: Mode): Priced {
  const quantity = draft.quantity;
  const warnings: Warning[] = [];
  const basis: Mode = draft.priceBasis === 'total' || (quantity ?? 1) === 1 ? 'total' : mode;
  const pay = draft.payable;
  const orig = draft.original;
  const empty = {
    originalUnitPrice: null, discountedUnitPrice: null, displayedOriginalAmount: orig,
    displayedPayableAmount: pay, discountAmount: null, calculatedAmount: null,
    priceSource: 'unknown' as const,
  };
  if (pay === null) return { basis, fields: empty, total: null, originalTotal: null, warnings };
  if (orig !== null && orig < pay) {
    warnings.push({ code: 'price', message: '할인 전 금액이 현재 금액보다 작아 할인액을 계산하지 않았습니다.' });
  }
  const discounted = orig !== null && orig >= pay;

  if (basis === 'unknown') {
    warnings.push({
      code: 'price',
      message: `수량 ${quantity}개의 표시 금액이 단가인지 총액인지 확인할 수 없어 표시 금액만 보존했습니다.`,
    });
    return { basis, fields: empty, total: null, originalTotal: null, warnings };
  }
  if (basis === 'unit') {
    const q = quantity as number;
    const total = pay * q;
    const originalTotal = orig === null ? null : orig * q;
    return {
      basis,
      fields: {
        originalUnitPrice: orig, discountedUnitPrice: pay, displayedOriginalAmount: null,
        displayedPayableAmount: null, discountAmount: discounted ? (orig as number - pay) * q : null,
        calculatedAmount: total, priceSource: 'unit',
      },
      total, originalTotal, warnings,
    };
  }
  // 라인 총액으로 해석한다.
  const divide = (amount: number | null): number | null =>
    amount !== null && quantity !== null && amount % quantity === 0 ? amount / quantity : null;
  const unit = divide(pay);
  if (quantity !== null && unit === null) {
    warnings.push({ code: 'price', message: NON_DIVISIBLE_MESSAGE });
  }
  return {
    basis,
    fields: {
      originalUnitPrice: divide(orig), discountedUnitPrice: unit,
      displayedOriginalAmount: orig, displayedPayableAmount: pay,
      discountAmount: discounted ? (orig as number) - pay : null,
      // 단가가 나누어떨어지지 않아도 라인 총액은 상품금액으로 보존한다.
      calculatedAmount: quantity !== null ? pay : null,
      priceSource: 'line-total',
    },
    total: pay, originalTotal: orig ?? pay, warnings,
  };
}

/** 알림에 쓰는 금액 표기. */
const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;

/** 합이 target인 진부분집합(비트 마스크). */
function subsetMasks(values: number[], target: number): number[] {
  const masks: number[] = [];
  if (values.length < 2 || values.length > 16) return masks;
  for (let mask = 1; mask < (1 << values.length) - 1; mask++) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) if (mask & (1 << i)) sum += values[i];
    if (sum === target) masks.push(mask);
  }
  return masks;
}

const subsetMatches = (values: number[], target: number) => subsetMasks(values, target).length > 0;

export function assemble(
  shop: Shop,
  parserVersion: string,
  sections: Section[],
  context: { importBatchId: string; importedAt: string },
): ParseResult {
  const items: PurchaseItem[] = [];
  const shippingGroups: ShippingGroup[] = [];
  const sellerSubtotals: SellerSubtotal[] = [];
  const warnings: Warning[] = [];
  let itemSeq = 0;
  let groupSeq = 0;
  const newGroupId = () => `${context.importBatchId}-${shop}-ship-${++groupSeq}`;

  for (const section of sections) {
    const sellerLabel = section.seller ?? '업체 미확인';
    if (section.drafts.length === 0) {
      if (section.subtotal) {
        warnings.push({
          code: 'boundary',
          message: `${sellerLabel}의 소계만 있고 품목을 찾지 못했습니다.`,
          evidence: section.subtotal.evidence,
        });
      }
      continue;
    }
    const mode = decideMode(section);
    const pairs = section.drafts.map((draft) => {
      const priced = price(draft, mode);
      const id = `${context.importBatchId}-${shop}-${++itemSeq}`;
      return { draft, priced, id };
    });
    const sub = section.subtotal;

    // 어느 행에도 배송 줄이 없고 업체 소계가 모든 행의 금액 합과 같으면, 소계에 표시된 배송비를
    // 이 업체 행들의 표시 배송비로 쓴다. 확정은 하지 않으며 사용자가 confirmShippingFee로 확인한다.
    if (sub && sub.shipping !== null && sub.merchandise !== null && pairs.every((p) => p.draft.shipping === null)) {
      const totals = pairs.map((p) => p.priced.total);
      const sum = totals.every((t) => t !== null) ? (totals as number[]).reduce((a, b) => a + b, 0) : null;
      if (sum !== null && (sum === sub.merchandise || sum === netMerchandise(sub))) {
        const fee = sub.shipping;
        const observation: ShippingObservation = {
          type: fee === 0 ? 'free' : 'paid', fee, threshold: null,
          bundle: fee > 0 && pairs.length > 1, evidence: { ...sub.evidence, kind: 'shipping' },
        };
        for (const pair of pairs) pair.draft.shipping = observation;
      }
    }

    // 배송 그룹: 묶음 근거가 있는 행만 업체 단위로 묶고, 개별 배송비는 행마다 둔다.
    const groupOf = new Map<string, string>();
    const bundlePairs = pairs.filter((pair) => pair.draft.shipping?.bundle);
    if (bundlePairs.length > 0) {
      const fees = new Set(bundlePairs.map((p) => p.draft.shipping?.fee).filter((f) => f != null));
      const thresholds = bundlePairs.map((p) => p.draft.shipping?.threshold).filter((t) => t != null);
      const group: ShippingGroup = {
        id: newGroupId(), shop, seller: section.seller, itemIds: bundlePairs.map((p) => p.id),
        displayedFee: fees.size > 0 ? [...fees][0] as number : null,
        freeShippingThreshold: thresholds.length > 0 ? thresholds[0] as number : null,
        // 무료 조건이 있으면 표시 금액을 예상 배송비로 확정하지 않는다.
        expectedFee: fees.size > 0 && thresholds.length === 0 ? [...fees][0] as number : null,
        confirmedFee: null, confirmedAt: null, budgetId: null,
      };
      if (fees.size > 1) {
        warnings.push({
          code: 'shipping',
          message: `${sellerLabel}의 묶음배송비가 행마다 달라 첫 값을 사용했습니다.`,
        });
      }
      shippingGroups.push(group);
      for (const pair of bundlePairs) groupOf.set(pair.id, group.id);
      // 묶음 근거가 일부 행에만 있고 다른 행에는 배송 표시가 없으면 연결 범위를 확정하지 않고 알린다.
      const unlinked = pairs.filter((p) => !p.draft.shipping);
      if (unlinked.length > 0) {
        const message = `${sellerLabel}의 묶음배송 표시가 ${bundlePairs.length}개 행에만 있고 `
          + `${unlinked.length}개 행에는 배송 표시가 없습니다. 같은 묶음인지 확인해 주세요.`;
        warnings.push({ code: 'shipping', message, evidence: bundlePairs[0].draft.shipping?.evidence });
        for (const pair of unlinked) pair.draft.warnings.push({ code: 'shipping', message });
      }
    }
    for (const pair of pairs) {
      const ship = pair.draft.shipping;
      if (!ship || ship.bundle || (ship.type !== 'paid' && ship.type !== 'conditional')) continue;
      const group: ShippingGroup = {
        id: newGroupId(), shop, seller: section.seller, itemIds: [pair.id],
        displayedFee: ship.fee, freeShippingThreshold: ship.threshold,
        expectedFee: ship.type === 'paid' ? ship.fee : null,
        confirmedFee: null, confirmedAt: null, budgetId: null,
      };
      shippingGroups.push(group);
      groupOf.set(pair.id, group.id);
    }

    // 업체 소계 대조. 불일치와 0원은 경고를 남기고 품목을 유지한다.
    // 상품금액과 주문합계가 모두 0원이면 쇼핑몰에서 선택하지 않은 업체로 보고 선택만 해제한다(2026-11-25 결정).
    // 일부만 반영한 소계와 합이 맞는 조합이 하나뿐이면 그 상품만 선택하고, 여럿이면 선택을 유지한다(2026-11-25 결정).
    const notChosen = sub !== null && sub.merchandise === 0 && sub.payable === 0;
    const buyable = pairs.filter((p) => !p.draft.unavailable);
    const totals = buyable.map((p) => p.priced.total);
    const allKnown = totals.every((t) => t !== null);
    const paySum = allKnown ? (totals as number[]).reduce((a, b) => a + b, 0) : null;
    const origSum = allKnown
      ? buyable.reduce((a, p) => a + (p.priced.originalTotal as number), 0) : null;
    let merchandiseMatched = false;
    let discountedMatched = true;
    let selectionScope: SellerSubtotal['selectionScope'] = 'unknown';
    const excluded = new Set<string>();
    let subsetMask: number | null = null;
    if (notChosen) {
      warnings.push({
        code: 'subtotal', evidence: sub.evidence,
        message: `${sellerLabel}의 상품금액과 주문합계가 0원이라 장바구니에서 선택하지 않은 업체로 보고 선택을 해제했습니다. 품목은 유지했습니다.`,
      });
    } else if (sub && sub.merchandise !== null && allKnown) {
      const netMatched = netMerchandise(sub) === paySum;
      merchandiseMatched = sub.merchandise === paySum || sub.merchandise === origSum || netMatched;
      if (merchandiseMatched && sub.merchandise !== paySum) {
        // 소계 상품금액이 할인 전 합계와 같으면 현재 금액은 할인액이나 결제금액으로 따로 확인한다.
        discountedMatched = netMatched || (sub.discount !== null && origSum !== null && origSum - sub.discount === paySum)
          || (sub.payable !== null && sub.payable - (sub.shipping ?? 0) === paySum);
        if (!discountedMatched) {
          warnings.push({
            code: 'subtotal', evidence: sub.evidence,
            message: `${sellerLabel}의 상품금액 소계는 할인 전 금액 합계와 같지만 현재 금액 합계 ${won(paySum as number)}은 `
              + '소계의 할인·결제금액으로 확인되지 않습니다.',
          });
        }
      }
      if (merchandiseMatched) {
        selectionScope = 'all';
      } else {
        const net = netMerchandise(sub);
        // 소계가 현재 금액, 할인 전 금액, 할인 뺀 금액 중 어느 것이든 맞는 조합을 모은다.
        const masks = new Set([
          ...subsetMasks(totals as number[], sub.merchandise),
          ...subsetMasks(buyable.map((p) => p.priced.originalTotal as number), sub.merchandise),
          ...(net === null ? [] : subsetMasks(totals as number[], net)),
        ]);
        if (masks.size > 0) selectionScope = 'subset';
        if (masks.size === 1 && sub.merchandise > 0) {
          subsetMask = [...masks][0];
          buyable.forEach((pair, index) => { if (!((subsetMask as number) & (1 << index))) excluded.add(pair.id); });
        }
      }
      if (sub.merchandise === 0 && (paySum as number) > 0) {
        warnings.push({
          code: 'subtotal', evidence: sub.evidence,
          message: `${sellerLabel}의 소계가 0원이지만 품목 금액 합계는 ${won(paySum as number)}입니다. 품목은 유지했습니다.`,
        });
      } else if (subsetMask !== null) {
        warnings.push({
          code: 'subtotal', evidence: sub.evidence,
          message: `${sellerLabel}의 상품금액 소계 ${won(sub.merchandise)}과 맞는 상품 ${buyable.length - excluded.size}개만 선택했습니다. `
            + `나머지 ${excluded.size}개는 선택을 해제했으니 확인해 주세요.`,
        });
      } else if (!merchandiseMatched) {
        warnings.push({
          code: 'subtotal', evidence: sub.evidence,
          message: `${sellerLabel}의 상품금액 소계 ${won(sub.merchandise)}이 품목 합계 ${won(paySum as number)}과 다릅니다.`
            + (selectionScope === 'subset' ? ' 일부 품목만 선택된 소계일 수 있습니다.' : '')
            + (sub.merchandise > (paySum as number) ? ' 복사하지 않은 상품이 있을 수 있습니다. 장바구니 처음부터 합계까지 복사했는지 확인해 주세요.' : ''),
        });
      }
    } else if (sub && sub.merchandise !== null && !allKnown) {
      warnings.push({
        code: 'subtotal', evidence: sub.evidence,
        message: `${sellerLabel}의 상품금액 소계 ${won(sub.merchandise)}을 품목 금액으로 대조할 수 없습니다.`,
      });
    } else if (sub && sub.payable === 0 && sub.merchandise === null) {
      warnings.push({
        code: 'subtotal', evidence: sub.evidence,
        message: `${sellerLabel}의 주문합계가 0원으로 표시되었습니다. 품목은 유지했습니다.`,
      });
    }
    if (sub && sub.merchandise !== null && sub.shipping !== null && sub.payable !== null) {
      const discount = sub.discount ?? 0;
      // 할인금액 줄이 없어도 품목의 현재 금액 합계와 배송비가 결제금액과 같으면 일치로 본다.
      const impliedByItems = merchandiseMatched && paySum !== null && paySum + sub.shipping === sub.payable;
      if (sub.merchandise - discount + sub.shipping !== sub.payable
        && sub.merchandise + sub.shipping !== sub.payable && !impliedByItems) {
        warnings.push({
          code: 'subtotal', evidence: sub.evidence,
          message: `${sellerLabel}의 소계 상품금액, 배송비, 결제금액이 서로 맞지 않습니다.`,
        });
      }
    }
    if (sub && sub.shipping !== null && !notChosen) {
      // 고정 배송비와, 무료 조건이 있어 금액이 부과되거나 면제될 수 있는 배송비를 나눈다.
      let fixedFee = 0;
      const optionalFees: number[] = [];
      let known = true;
      const counted = new Set<string>();
      for (const pair of pairs) {
        const ship = pair.draft.shipping;
        const groupId = groupOf.get(pair.id);
        if (!ship) { known = false; continue; }
        if (groupId) {
          if (counted.has(groupId)) continue;
          counted.add(groupId);
          const group = shippingGroups.find((g) => g.id === groupId);
          if (group?.displayedFee == null) known = false;
          else if (group.freeShippingThreshold !== null) optionalFees.push(group.displayedFee);
          else fixedFee += group.displayedFee;
        } else if (ship.type === 'free') {
          continue;
        } else {
          known = false;
        }
      }
      if (known && optionalFees.length <= 12) {
        const possible = new Set<number>([fixedFee]);
        for (const fee of optionalFees) for (const base of [...possible]) possible.add(base + fee);
        if (!possible.has(sub.shipping)) {
          const conditional = optionalFees.length > 0
            ? ` (무료 조건 배송비 ${optionalFees.map(won).join(', ')}은 면제될 수 있음)` : '';
          warnings.push({
            code: 'shipping', evidence: sub.evidence,
            message: `${sellerLabel}의 배송비 소계 ${won(sub.shipping)}이 품목 배송비 합계 ${won(fixedFee)}${conditional}과 다릅니다.`,
          });
        }
      }
    }

    for (const { draft, priced, id } of pairs) {
      const ship = draft.shipping;
      const itemWarnings = [...draft.warnings, ...priced.warnings];
      if (draft.unavailable) {
        itemWarnings.push({ code: 'selection', message: `${draft.unavailable} 상품이라 선택을 해제했습니다. 구매할 수 있는지 확인해 주세요.` });
      } else if (notChosen) {
        itemWarnings.push({ code: 'selection', message: '장바구니에서 선택하지 않은 업체로 보여 선택을 해제했습니다. 요청하려면 선택해 주세요.' });
      } else if (excluded.has(id)) {
        itemWarnings.push({ code: 'selection', message: '장바구니 합계에 반영되지 않은 상품으로 보여 선택을 해제했습니다. 요청하려면 선택해 주세요.' });
      } else if (selectionScope === 'subset' && subsetMask === null) {
        itemWarnings.push({ code: 'selection', message: '장바구니 합계에는 이 업체 상품의 일부만 반영됐습니다. 요청할 상품인지 확인해 주세요.' });
      }
      if (draft.quantity === null) {
        itemWarnings.push({ code: 'quantity', message: '수량을 읽지 못했습니다. 수량을 확인해 주세요.' });
      }
      if (draft.payable === null) {
        itemWarnings.push({ code: 'price', message: '표시 금액을 읽지 못했습니다. 금액을 확인해 주세요.' });
      }
      const hasCouponPair = (shop === 'gmarket' || shop === 'coupang') && draft.original !== null && draft.payable !== null
        && draft.original > draft.payable;
      // 적용 전 금액은 소계 상품금액이 업체의 적용 전 합계와 같을 때만 대조된 것으로 본다.
      const amountVerification = hasCouponPair ? {
        beforeCoupon: !draft.unavailable && !notChosen && sub !== null && sub.merchandise !== null
          && origSum !== null && sub.merchandise === origSum,
        afterCoupon: !draft.unavailable && merchandiseMatched && discountedMatched && priced.basis !== 'unknown',
      } : null;
      items.push({
        ...(amountVerification ? { amountVerification } : {}),
        id, importBatchId: context.importBatchId, shop, seller: draft.seller,
        productId: draft.productId, productName: draft.productName, option: draft.option,
        productUrl: draft.productUrl, quantity: draft.quantity, unit: draft.unit, selected: !notChosen && !excluded.has(id) && !draft.unavailable,
        ...priced.fields,
        priceVerified: !draft.unavailable && merchandiseMatched && discountedMatched && priced.basis !== 'unknown'
          && priced.fields.discountedUnitPrice !== null && draft.quantity !== null,
        shippingGroupId: groupOf.get(id) ?? null,
        displayedShippingFee: ship?.fee ?? null,
        shippingType: ship?.type ?? 'unknown',
        freeShippingThreshold: ship?.threshold ?? null,
        shippingFeeConfirmed: false,
        budgetId: null, budgetName: null, purpose: null, parentItemId: null,
        importedAt: context.importedAt, parserVersion,
        warnings: itemWarnings,
        sourceEvidence: draft.evidence,
        userVerified: false,
      });
    }

    if (sub) {
      sellerSubtotals.push({
        seller: section.seller, itemIds: pairs.map((p) => p.id),
        merchandise: sub.merchandise, discount: sub.discount, shipping: sub.shipping,
        payable: sub.payable, selectionScope, evidence: [sub.evidence],
      });
    }
  }

  if (items.length === 0) {
    warnings.push({ code: 'boundary', message: '품목을 찾지 못했습니다. 입력 범위나 쇼핑몰 선택을 확인해 주세요.' });
  }
  return { items, shippingGroups, sellerSubtotals, warnings };
}
