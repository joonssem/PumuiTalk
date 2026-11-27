// 받은 품의(V1 품목)와 다시 복사한 장바구니(ParseResult)를 한 쇼핑몰 단위로 대조한다.
// 순수 함수이며 입력을 바꾸지 않는다. 저장·DB·화면 상태는 다루지 않는다.
// 자동 연결은 상품 ID·상세 URL이 유일하게 맞고 업체·옵션 충돌이 없을 때만 한다. 이름 유사성은 후보로만 쓴다.
import type { MessageAmount, MessageItem, MessageShippingGroup } from '../../messenger/index.ts';
import { applyPriceBasis, hasCouponPrice } from '../purchase/price-basis.ts';
import type { ParseResult, PurchaseItem, Shop, ShippingGroup } from '../../parsers/types.ts';

export type CartLink = { itemNumber: number; cartItemId: string };
/** links: 사용자가 직접 연결한 쌍. detached: 사용자가 해제해 자동 연결하지 않을 품목 번호. */
export type CartLinkState = { links: readonly CartLink[]; detached: readonly number[] };
export const EMPTY_LINK_STATE: CartLinkState = Object.freeze({ links: Object.freeze([]), detached: Object.freeze([]) }) as CartLinkState;

export type CartComparisonInput = {
  shop: Shop;
  messageItems: readonly MessageItem[];
  messageShippingGroups?: readonly MessageShippingGroup[];
  cart: ParseResult;
  linkState?: CartLinkState;
};

export type CartItemStatus = 'match' | 'different' | 'unverified' | 'needs-link' | 'not-found';
export type CompareStatus = 'same' | 'changed' | 'unknown';
export type FieldConflict = 'seller' | 'option';
export type ValueComparison<T> = { original: T | null; current: T | null; status: CompareStatus };
export type AmountComparison = { original: MessageAmount; current: MessageAmount; status: CompareStatus };
export type CartCandidate = {
  cartItemId: string;
  reason: 'product-id' | 'url' | 'name';
  conflicts: FieldConflict[];
  /** 이 행이 다른 품목에 연결돼 있으면 그 품목 번호. */
  takenBy: number | null;
};
export type CartItemComparison = {
  itemNumber: number;
  status: CartItemStatus;
  linkedBy: 'product-id' | 'url' | 'manual' | null;
  cartItemId: string | null;
  candidates: CartCandidate[];
  conflicts: FieldConflict[];
  quantity: ValueComparison<number>;
  unitPrice: AmountComparison;
  amount: AmountComparison;
};
export type ShippingNotComparableReason =
  | 'not-all-linked' | 'split-cart-groups' | 'cart-group-has-other-items' | 'cart-group-shared' | 'no-cart-group';
/** 참고 비교일 뿐 합계에 더하지 않는다. 메시지 배송 그룹마다 한 번만 나온다. */
export type ShippingGroupComparison = {
  label: string;
  status: CompareStatus | 'not-comparable';
  reason: ShippingNotComparableReason | null;
  cartGroupId: string | null;
  original: MessageAmount;
  current: MessageAmount | null;
};
export type CartLinkIssue = {
  code: 'link-unknown-item' | 'link-unknown-cart-item' | 'link-duplicate-cart-item' | 'link-duplicate-item';
  itemNumber?: number;
  cartItemId?: string;
};
export type CartComparisonResult = {
  items: CartItemComparison[];
  shippingGroups: ShippingGroupComparison[];
  /** 복사 범위에 있으나 어느 품목에도 연결되지 않은 장바구니 행. */
  unmatchedCartItemIds: string[];
  /** 대조 쇼핑몰이 아니어서 제외한 장바구니 행. */
  ignoredCartItemIds: string[];
  /** 대조 쇼핑몰이 아니어서 제외한 품의 품목. */
  otherShopItemNumbers: number[];
  issues: CartLinkIssue[];
  counts: Record<CartItemStatus, number>;
};

// ---- 수동 연결 ----

export function linkCartItem(state: CartLinkState, itemNumber: number, cartItemId: string): CartLinkState {
  const other = state.links.find((link) => link.cartItemId === cartItemId && link.itemNumber !== itemNumber);
  if (other) throw new RangeError(`장바구니 행이 이미 품목 ${other.itemNumber}에 연결돼 있습니다.`);
  return {
    links: [...state.links.filter((link) => link.itemNumber !== itemNumber), { itemNumber, cartItemId }],
    detached: state.detached.filter((n) => n !== itemNumber),
  };
}

export function unlinkCartItem(state: CartLinkState, itemNumber: number): CartLinkState {
  return {
    links: state.links.filter((link) => link.itemNumber !== itemNumber),
    detached: state.detached.includes(itemNumber) ? [...state.detached] : [...state.detached, itemNumber],
  };
}

// ---- 식별 ----

/** 파서와 같은 규칙으로 상세 URL에서 상품 ID를 뽑는다. 아이스크림몰은 ID 규칙이 없어 URL로만 비교한다. */
export function productIdFromUrl(shop: Shop, url: string | null): string | null {
  if (!url) return null;
  switch (shop) {
    case 'gmarket': return /goodscode=(\d+)/i.exec(url)?.[1] ?? /\/item\/(\d+)/i.exec(url)?.[1] ?? null;
    case 'elevenst': return /\/products\/(\d+)/i.exec(url)?.[1] ?? /[?&](?:prdNo|productNo)=(\d+)/i.exec(url)?.[1] ?? null;
    case 'yes24': return /\/goods\/(\d+)/i.exec(url)?.[1] ?? null;
    default: return null;
  }
}

/** 호스트 대소문자·http/https·조각(#)·끝 슬래시·쿼리 순서 차이를 없앤다. 해석할 수 없으면 null. */
export function normalizeProductUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const params = [...parsed.searchParams.entries()].sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1));
    const query = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.host}${path}${query ? `?${query}` : ''}`;
  } catch {
    return null;
  }
}

const normText = (text: string | null) => (text === null ? null : text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase() || null);
const compactName = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
const nameTokens = (name: string) => new Set(name.normalize('NFKC').toLowerCase().split(/[\s\p{P}\p{S}]+/u).filter(Boolean));

function namesSimilar(a: string, b: string): boolean {
  const ca = compactName(a);
  const cb = compactName(b);
  if (ca.length < 2 || cb.length < 2) return false;
  if (ca === cb || ca.includes(cb) || cb.includes(ca)) return true;
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  const shared = [...ta].filter((t) => tb.has(t)).length;
  return shared / new Set([...ta, ...tb]).size >= 0.5;
}

function conflictsOf(item: MessageItem, row: PurchaseItem): FieldConflict[] {
  const conflicts: FieldConflict[] = [];
  const [ms, rs] = [normText(item.seller), normText(row.seller)];
  if (ms !== null && rs !== null && ms !== rs) conflicts.push('seller');
  const [mo, ro] = [normText(item.option), normText(row.option)];
  if (mo !== null && ro !== null && mo !== ro) conflicts.push('option');
  return conflicts;
}

// ---- 값 비교 ----

const UNKNOWN_AMOUNT: MessageAmount = { value: null, status: 'unknown' };
const cartAmount = (value: number | null, verified: boolean): MessageAmount =>
  value === null ? { ...UNKNOWN_AMOUNT } : { value, status: verified ? 'confirmed' : 'unconfirmed' };
const compareValues = (a: number | null, b: number | null): CompareStatus =>
  a === null || b === null ? 'unknown' : a === b ? 'same' : 'changed';

function compareAmount(original: MessageAmount, current: MessageAmount): AmountComparison {
  return { original: { ...original }, current, status: compareValues(original.value, current.value) };
}

/**
 * 요청이 쿠폰 적용 전 가격으로 왔으면 장바구니 행도 적용 전 가격으로 맞춰 비교한다.
 * 장바구니를 새로 분석한 행은 적용 후 가격이라, 맞추지 않으면 값이 그대로여도 차이가 된다.
 */
function onRequestBasis(item: MessageItem, row: PurchaseItem): PurchaseItem {
  if (!hasCouponPrice(row)) return row;
  const list = row.displayedOriginalAmount;
  const sentBeforeCoupon = item.amount.value === list
    || (item.unitPrice.value !== null && row.quantity !== null && item.unitPrice.value * row.quantity === list);
  return sentBeforeCoupon ? applyPriceBasis([row], 'before-coupon').items[0] : row;
}

// ---- 대조 ----

export function compareCart(input: CartComparisonInput): CartComparisonResult {
  const { shop } = input;
  const items = input.messageItems.filter((item) => item.shop === shop);
  const otherShopItemNumbers = input.messageItems.filter((item) => item.shop !== shop).map((item) => item.number);
  const rows = input.cart.items.filter((row) => row.shop === shop);
  const ignoredCartItemIds = input.cart.items.filter((row) => row.shop !== shop).map((row) => row.id);
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const itemNumbers = new Set(items.map((item) => item.number));
  const state = input.linkState ?? EMPTY_LINK_STATE;

  // 1. 수동 연결 검증: 없는 품목·행, 같은 행 중복, 같은 품목 중복은 보고하고 쓰지 않는다.
  const issues: CartLinkIssue[] = [];
  const valid: CartLink[] = [];
  for (const link of state.links) {
    if (!itemNumbers.has(link.itemNumber)) issues.push({ code: 'link-unknown-item', itemNumber: link.itemNumber });
    else if (!rowById.has(link.cartItemId)) issues.push({ code: 'link-unknown-cart-item', itemNumber: link.itemNumber, cartItemId: link.cartItemId });
    else valid.push(link);
  }
  const countBy = <K>(key: (link: CartLink) => K) => {
    const counts = new Map<K, number>();
    for (const link of valid) counts.set(key(link), (counts.get(key(link)) ?? 0) + 1);
    return counts;
  };
  const rowUses = countBy((link) => link.cartItemId);
  const itemUses = countBy((link) => link.itemNumber);
  for (const [cartItemId, n] of rowUses) if (n > 1) issues.push({ code: 'link-duplicate-cart-item', cartItemId });
  for (const [itemNumber, n] of itemUses) if (n > 1) issues.push({ code: 'link-duplicate-item', itemNumber });
  const linkOf = new Map<number, { cartItemId: string; by: CartItemComparison['linkedBy'] }>();
  const takenBy = new Map<string, number>();
  for (const link of valid) {
    if ((rowUses.get(link.cartItemId) ?? 0) > 1 || (itemUses.get(link.itemNumber) ?? 0) > 1) continue;
    linkOf.set(link.itemNumber, { cartItemId: link.cartItemId, by: 'manual' });
    takenBy.set(link.cartItemId, link.itemNumber);
  }
  const detached = new Set(state.detached);

  // 2. 후보 찾기: 상품 ID·URL이 강한 후보, 강한 후보가 없을 때만 이름 후보.
  const candidatesOf = new Map<number, Omit<CartCandidate, 'takenBy'>[]>();
  for (const item of items) {
    const id = productIdFromUrl(shop, item.productUrl);
    const url = normalizeProductUrl(item.productUrl);
    const strong: Omit<CartCandidate, 'takenBy'>[] = [];
    for (const row of rows) {
      const rowId = row.productId ?? productIdFromUrl(shop, row.productUrl);
      const reason = id !== null && rowId === id ? 'product-id' : url !== null && normalizeProductUrl(row.productUrl) === url ? 'url' : null;
      if (reason) strong.push({ cartItemId: row.id, reason, conflicts: conflictsOf(item, row) });
    }
    candidatesOf.set(item.number, strong.length > 0 ? strong : rows
      .filter((row) => namesSimilar(item.productName, row.productName))
      .map((row) => ({ cartItemId: row.id, reason: 'name' as const, conflicts: conflictsOf(item, row) })));
  }

  // 3. 자동 연결: 유일한 강한 후보, 충돌 없음, 수동으로 잡히지 않은 행, 다른 품목과 경합하지 않을 때만.
  const proposals = new Map<number, Omit<CartCandidate, 'takenBy'>>();
  for (const item of items) {
    if (linkOf.has(item.number) || detached.has(item.number)) continue;
    const list = candidatesOf.get(item.number) ?? [];
    if (list.length !== 1 || list[0].reason === 'name' || list[0].conflicts.length > 0) continue;
    if (takenBy.has(list[0].cartItemId)) continue;
    proposals.set(item.number, list[0]);
  }
  const proposedRows = new Map<string, number>();
  for (const p of proposals.values()) proposedRows.set(p.cartItemId, (proposedRows.get(p.cartItemId) ?? 0) + 1);
  for (const [itemNumber, p] of proposals) {
    if ((proposedRows.get(p.cartItemId) ?? 0) > 1) continue;
    linkOf.set(itemNumber, { cartItemId: p.cartItemId, by: p.reason as 'product-id' | 'url' });
    takenBy.set(p.cartItemId, itemNumber);
  }

  // 4. 품목별 결과.
  const results: CartItemComparison[] = items.map((item) => {
    const link = linkOf.get(item.number) ?? null;
    const row = link ? onRequestBasis(item, rowById.get(link.cartItemId) as PurchaseItem) : null;
    const candidates = (candidatesOf.get(item.number) ?? []).map((c) => {
      const owner = takenBy.get(c.cartItemId);
      return { ...c, conflicts: [...c.conflicts], takenBy: owner === undefined || owner === item.number ? null : owner };
    });
    const quantity: ValueComparison<number> = {
      original: item.quantity, current: row?.quantity ?? null, status: compareValues(item.quantity, row?.quantity ?? null),
    };
    const unitPrice = compareAmount(item.unitPrice, row ? cartAmount(row.discountedUnitPrice, row.priceVerified) : { ...UNKNOWN_AMOUNT });
    const amount = compareAmount(item.amount, row ? cartAmount(row.calculatedAmount, row.priceVerified) : { ...UNKNOWN_AMOUNT });
    let status: CartItemStatus;
    if (row) {
      const fields = [quantity.status, unitPrice.status, amount.status];
      status = fields.includes('changed') ? 'different' : fields.includes('unknown') ? 'unverified' : 'match';
    } else {
      status = candidates.length > 0 || detached.has(item.number) ? 'needs-link' : 'not-found';
    }
    return {
      itemNumber: item.number, status, linkedBy: link?.by ?? null, cartItemId: link?.cartItemId ?? null,
      candidates, conflicts: row ? conflictsOf(item, row) : [], quantity, unitPrice, amount,
    };
  });

  // 5. 묶음배송 참고 비교: 메시지 그룹 ↔ 장바구니 그룹이 1:1로 맞을 때만. 합산하지 않는다.
  const cartGroups = new Map<string, ShippingGroup>(input.cart.shippingGroups.filter((g) => g.shop === shop).map((g) => [g.id, g]));
  type ShippingDraft = { group: MessageShippingGroup; reason: ShippingNotComparableReason | null; cartGroup: ShippingGroup | undefined };
  const drafts = (input.messageShippingGroups ?? []).map((group): ShippingDraft => {
    const linkedRows = group.itemNumbers.map((n) => linkOf.get(n)?.cartItemId).map((id) => (id ? rowById.get(id) : undefined));
    let reason: ShippingNotComparableReason | null = null;
    let cartGroup: ShippingGroup | undefined;
    if (group.itemNumbers.length === 0 || linkedRows.some((r) => r === undefined)) reason = 'not-all-linked';
    else {
      const ids = new Set(linkedRows.map((r) => (r as PurchaseItem).shippingGroupId));
      if (ids.has(null)) reason = 'no-cart-group';
      else if (ids.size > 1) reason = 'split-cart-groups';
      else {
        cartGroup = cartGroups.get([...ids][0] as string);
        if (!cartGroup) reason = 'no-cart-group';
        else {
          const members = new Set([...cartGroup.itemIds, ...rows.filter((r) => r.shippingGroupId === cartGroup!.id).map((r) => r.id)]);
          const linkedIds = new Set(linkedRows.map((r) => (r as PurchaseItem).id));
          if (members.size !== linkedIds.size || [...members].some((id) => !linkedIds.has(id))) reason = 'cart-group-has-other-items';
        }
      }
    }
    return { group, reason, cartGroup: reason === null ? cartGroup : undefined };
  });
  const groupUses = new Map<string, number>();
  for (const d of drafts) if (d.cartGroup) groupUses.set(d.cartGroup.id, (groupUses.get(d.cartGroup.id) ?? 0) + 1);
  const shippingGroups: ShippingGroupComparison[] = drafts.map(({ group, reason, cartGroup }) => {
    const original = { ...group.fee };
    if (cartGroup && (groupUses.get(cartGroup.id) ?? 0) > 1) reason = 'cart-group-shared';
    if (reason !== null || !cartGroup) {
      return { label: group.label, status: 'not-comparable', reason: reason ?? 'no-cart-group', cartGroupId: null, original, current: null };
    }
    const current: MessageAmount = cartGroup.confirmedFee !== null
      ? { value: cartGroup.confirmedFee, status: 'confirmed' }
      : cartAmount(cartGroup.displayedFee ?? cartGroup.expectedFee, false);
    return { label: group.label, status: compareValues(original.value, current.value), reason: null, cartGroupId: cartGroup.id, original, current };
  });

  const counts: Record<CartItemStatus, number> = { match: 0, different: 0, unverified: 0, 'needs-link': 0, 'not-found': 0 };
  for (const r of results) counts[r.status]++;
  return {
    items: results,
    shippingGroups,
    unmatchedCartItemIds: rows.filter((row) => !takenBy.has(row.id)).map((row) => row.id),
    ignoredCartItemIds,
    otherShopItemNumbers,
    issues,
    counts,
  };
}
