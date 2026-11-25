import type { PurchaseItem, ShippingGroup, Won } from '../../parsers/types.ts';
import { countableItems } from '../budget/index.ts';

/** 배송비 확정 기록. ShippingGroup과 별도로 보관해 확정 당시의 소속·선택·수량·예산을 함께 기억한다. */
export type ShippingConfirmation = {
  groupId: string;
  /** 0은 무료로 확정한 값이다. 미확인은 기록이 없는 상태로 나타낸다. */
  fee: Won;
  budgetId: string | null;
  confirmedAt: string;
  /** 확정 당시 선택된 소속 품목의 id·수량·예산 지문. 달라지면 확정값을 쓰지 않는다. */
  basis: string;
};

export type ShippingGroupStatus = 'empty' | 'unconfirmed' | 'needs-budget' | 'confirmed' | 'stale';

export interface ShippingGroupReview {
  groupId: string;
  status: ShippingGroupStatus;
  selection: 'all' | 'partial' | 'none';
  memberItemIds: string[];
  selectedItemIds: string[];
  /** 선택된 소속 품목의 예산(중복 제거, 처음 나온 순서). */
  budgetIds: string[];
  hasUnassignedBudget: boolean;
  /** 원본 표시·예상 금액과 무료 기준. null은 미확인, 0은 무료다. */
  displayedFee: Won | null;
  expectedFee: Won | null;
  freeShippingThreshold: Won | null;
  /** 유효한 확정이 있을 때만 값이 있다. */
  confirmedFee: Won | null;
  confirmedBudgetId: string | null;
  reasons: string[];
}

export type ShippingReview = { groups: ShippingGroupReview[]; orphanItemIds: string[] };

export type ConfirmShippingInput = { groupId: string; fee: Won; budgetId?: string | null; confirmedAt: string };
export type ConfirmShippingResult =
  | { ok: true; confirmations: ShippingConfirmation[] }
  | {
    ok: false;
    code: 'group-not-found' | 'invalid-fee' | 'no-selected-items' | 'budget-decision-required' | 'invalid-budget';
    message: string;
  };

interface Membership {
  members: PurchaseItem[];
  selected: PurchaseItem[];
  /** 장바구니에서 가져온 묶음의 일부가 선택에서 빠졌는지(담지 않음·삭제·선택 해제). */
  partial: boolean;
  budgetIds: string[];
  hasUnassignedBudget: boolean;
  basis: string;
}

function membership(group: ShippingGroup, counted: readonly PurchaseItem[]): Membership {
  const members = counted.filter((item) => item.shippingGroupId === group.id);
  const selected = members.filter((item) => item.selected);
  const budgetIds = [...new Set(selected.map((item) => item.budgetId).filter((id): id is string => id !== null))];
  const basis = JSON.stringify([
    group.id,
    ...[...selected].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((item) => [item.id, item.quantity, item.budgetId]),
  ]);
  // 분할 행은 원본 품목이 담긴 것으로 본다.
  const included = new Set(selected.flatMap((item) => (item.parentItemId === null ? [item.id] : [item.id, item.parentItemId])));
  const partial = selected.length < members.length || group.itemIds.some((id) => !included.has(id));
  return { members, selected, partial, budgetIds, hasUnassignedBudget: selected.some((item) => item.budgetId === null), basis };
}

/** 표시·예상 금액이 모두 0원으로 명시된 경우만 무료로 보고, 미확인(null)은 유료일 수 있다고 본다. */
function mayBePaid(group: ShippingGroup): boolean {
  return !(group.displayedFee === 0 && (group.expectedFee === null || group.expectedFee === 0));
}

function budgetCount(m: Membership): number {
  return m.budgetIds.length + (m.hasUnassignedBudget ? 1 : 0);
}

function latestConfirmation(confirmations: readonly ShippingConfirmation[], groupId: string): ShippingConfirmation | undefined {
  return [...confirmations].reverse().find((c) => c.groupId === groupId);
}

/** 그룹별 선택 무결성과 확정 상태를 계산한다. 아무것도 확정하거나 바꾸지 않는다. */
export function reviewShippingGroups(
  groups: readonly ShippingGroup[],
  items: readonly PurchaseItem[],
  confirmations: readonly ShippingConfirmation[] = [],
): ShippingReview {
  const counted = countableItems(items);
  const groupIds = new Set(groups.map((group) => group.id));
  const orphanItemIds = counted
    .filter((item) => item.shippingGroupId !== null && !groupIds.has(item.shippingGroupId))
    .map((item) => item.id);

  const reviews = groups.map((group): ShippingGroupReview => {
    const m = membership(group, counted);
    const selection = m.selected.length === 0 ? 'none' : m.partial ? 'partial' : 'all';
    const confirmation = latestConfirmation(confirmations, group.id);
    const reasons: string[] = [];
    let status: ShippingGroupStatus;
    let valid = false;
    if (selection === 'none') {
      status = 'empty';
      reasons.push('선택된 품목이 없어 배송비를 집계하지 않습니다.');
    } else if (confirmation && confirmation.basis === m.basis) {
      status = 'confirmed';
      valid = true;
    } else if (confirmation) {
      status = 'stale';
      reasons.push('확정 후 품목 선택·수량·예산이 바뀌어 배송비를 다시 확인해야 합니다.');
    } else if (mayBePaid(group) && budgetCount(m) > 1) {
      status = 'needs-budget';
      reasons.push('여러 예산에 걸친 배송비입니다. 부담 예산을 정한 뒤 확정해 주세요.');
    } else {
      status = 'unconfirmed';
    }
    if (selection === 'partial') reasons.push('그룹의 일부 품목만 선택되어 표시 배송비가 달라질 수 있습니다.');
    if (group.freeShippingThreshold !== null && !valid) {
      reasons.push(`${group.freeShippingThreshold.toLocaleString('ko-KR')}원 이상 무료 조건은 자동으로 적용하지 않습니다.`);
    }
    return {
      groupId: group.id, status, selection,
      memberItemIds: m.members.map((item) => item.id), selectedItemIds: m.selected.map((item) => item.id),
      budgetIds: m.budgetIds, hasUnassignedBudget: m.hasUnassignedBudget,
      displayedFee: group.displayedFee, expectedFee: group.expectedFee, freeShippingThreshold: group.freeShippingThreshold,
      confirmedFee: valid ? (confirmation as ShippingConfirmation).fee : null,
      confirmedBudgetId: valid ? (confirmation as ShippingConfirmation).budgetId : null,
      reasons,
    };
  });
  return { groups: reviews, orphanItemIds };
}

/**
 * 사용자가 확인한 배송비를 확정한다. 유료이면서 여러 예산에 걸친 그룹은 부담 예산 없이 확정하지 않는다.
 * 할인·조건부 무료는 자동으로 계산하지 않으며, 사용자가 명시한 fee만 기록한다.
 */
export function confirmShippingFee(
  groups: readonly ShippingGroup[],
  items: readonly PurchaseItem[],
  confirmations: readonly ShippingConfirmation[],
  input: ConfirmShippingInput,
): ConfirmShippingResult {
  const group = groups.find((g) => g.id === input.groupId);
  if (!group) return { ok: false, code: 'group-not-found', message: '배송 그룹을 찾을 수 없습니다.' };
  if (typeof input.fee !== 'number' || !Number.isSafeInteger(input.fee) || input.fee < 0) {
    return { ok: false, code: 'invalid-fee', message: '배송비는 0 이상의 정수(원)여야 합니다.' };
  }
  if (input.budgetId !== undefined && input.budgetId !== null
    && (typeof input.budgetId !== 'string' || input.budgetId.trim() === '')) {
    return { ok: false, code: 'invalid-budget', message: '부담 예산 ID가 비어 있습니다.' };
  }
  const m = membership(group, countableItems(items));
  if (m.selected.length === 0) {
    return { ok: false, code: 'no-selected-items', message: '선택된 품목이 없는 그룹은 배송비를 확정할 수 없습니다.' };
  }
  let budgetId: string | null = input.budgetId ?? null;
  if (input.fee > 0 && budgetId === null) {
    if (budgetCount(m) > 1) {
      return { ok: false, code: 'budget-decision-required', message: '여러 예산에 걸친 유료 배송비는 부담 예산을 정해야 확정할 수 있습니다.' };
    }
    budgetId = m.budgetIds[0] ?? null;
  }
  const record: ShippingConfirmation = {
    groupId: group.id, fee: input.fee, budgetId, confirmedAt: input.confirmedAt, basis: m.basis,
  };
  return { ok: true, confirmations: [...confirmations.filter((c) => c.groupId !== group.id), record] };
}

export function clearShippingConfirmation(
  confirmations: readonly ShippingConfirmation[],
  groupId: string,
): ShippingConfirmation[] {
  return confirmations.filter((c) => c.groupId !== groupId);
}

/**
 * 유효한 확정만 ShippingGroup의 confirmedFee·confirmedAt·budgetId에 반영한다.
 * 표시·예상 금액, 무료 기준, itemIds는 그대로 둔다. 결과는 메시지 V1 빌더에 그대로 넣을 수 있다.
 */
export function applyShippingConfirmations(
  groups: readonly ShippingGroup[],
  items: readonly PurchaseItem[],
  confirmations: readonly ShippingConfirmation[],
): ShippingGroup[] {
  const review = new Map(reviewShippingGroups(groups, items, confirmations).groups.map((r) => [r.groupId, r]));
  return groups.map((group) => {
    const r = review.get(group.id) as ShippingGroupReview;
    if (r.status !== 'confirmed') return { ...group, confirmedFee: null, confirmedAt: null, budgetId: null };
    const confirmation = latestConfirmation(confirmations, group.id) as ShippingConfirmation;
    return { ...group, confirmedFee: confirmation.fee, confirmedAt: confirmation.confirmedAt, budgetId: confirmation.budgetId };
  });
}

// ---- 수동 배송 그룹 ----
// 파서가 배송 그룹을 만들지 못한 품목(배송 줄 없음, 무료로 읽힘, 직접 등록)에 사용자가 배송비를 입력할 수 있도록
// 사용자가 명시적으로 고른 품목만 묶는 그룹을 만든다. 금액·예산은 추측하지 않고 confirmShippingFee로만 확정한다.

export const MANUAL_SHIPPING_PREFIX = 'manual-ship:';
const MANUAL_KEY = /^[A-Za-z0-9._-]{1,64}$/;

export type CreateManualShippingGroupInput = {
  /** 호출자가 만든 고유 키(예: crypto.randomUUID()). 그룹 id는 'manual-ship:'+key. */
  key: string;
  /** 사용자가 고른 품목 id. 순서대로 그룹 itemIds에 들어간다. */
  itemIds: readonly string[];
};
export type ManualShippingErrorCode =
  | 'no-items' | 'duplicate-item' | 'item-not-found' | 'split-item' | 'already-grouped'
  | 'mixed-shop' | 'mixed-seller' | 'seller-unknown' | 'invalid-key' | 'group-exists';
export type CreateManualShippingGroupResult =
  | { ok: true; group: ShippingGroup; groups: ShippingGroup[]; items: PurchaseItem[] }
  | { ok: false; code: ManualShippingErrorCode; message: string; itemIds?: string[] };

export type RemoveManualShippingGroupResult =
  | { ok: true; groups: ShippingGroup[]; items: PurchaseItem[]; confirmations: ShippingConfirmation[] }
  | { ok: false; code: 'group-not-found' | 'not-manual'; message: string };

export function isManualShippingGroup(group: Pick<ShippingGroup, 'id'>): boolean {
  return group.id.startsWith(MANUAL_SHIPPING_PREFIX);
}

const fail = (code: ManualShippingErrorCode, message: string, itemIds?: string[]): CreateManualShippingGroupResult =>
  (itemIds === undefined ? { ok: false, code, message } : { ok: false, code, message, itemIds });

export function createManualShippingGroup(
  groups: readonly ShippingGroup[],
  items: readonly PurchaseItem[],
  input: CreateManualShippingGroupInput,
): CreateManualShippingGroupResult {
  if (typeof input.key !== 'string' || !MANUAL_KEY.test(input.key)) {
    return fail('invalid-key', '수동 배송 그룹 키는 영문·숫자·. _ - 1~64자여야 합니다.');
  }
  const id = `${MANUAL_SHIPPING_PREFIX}${input.key}`;
  if (groups.some((group) => group.id === id)) return fail('group-exists', '같은 id의 배송 그룹이 이미 있습니다.');
  if (input.itemIds.length === 0) return fail('no-items', '배송비를 입력할 품목을 하나 이상 골라 주세요.');

  const seen = new Set<string>();
  const duplicates = [...new Set(input.itemIds.filter((itemId) => (seen.has(itemId) ? true : (seen.add(itemId), false))))];
  if (duplicates.length > 0) return fail('duplicate-item', '같은 품목을 두 번 골랐습니다.', duplicates);
  const byId = new Map(items.map((item) => [item.id, item]));
  const missing = input.itemIds.filter((itemId) => !byId.has(itemId));
  if (missing.length > 0) return fail('item-not-found', '목록에 없는 품목입니다.', missing);
  const chosen = input.itemIds.map((itemId) => byId.get(itemId) as PurchaseItem);

  // 분할 행과 분할 원본은 소속이 원본 기준으로 움직이므로 따로 묶지 않는다.
  const parents = new Set(items.map((item) => item.parentItemId).filter((pid): pid is string => pid !== null));
  const split = chosen.filter((item) => item.parentItemId !== null || parents.has(item.id)).map((item) => item.id);
  if (split.length > 0) return fail('split-item', '수량을 예산별로 나눈 품목은 따로 묶을 수 없습니다. 분할 전 원본 품목에서 묶어 주세요.', split);
  // 이미 그룹이 있는 품목(파서 그룹, 수동 그룹, 사라진 그룹 id 포함)은 옮기지 않는다.
  const grouped = chosen.filter((item) => item.shippingGroupId !== null).map((item) => item.id);
  if (grouped.length > 0) return fail('already-grouped', '이미 배송 그룹에 속한 품목입니다.', grouped);
  if (new Set(chosen.map((item) => item.shop)).size > 1) {
    return fail('mixed-shop', '서로 다른 쇼핑몰 품목은 한 배송비로 묶을 수 없습니다.', chosen.map((item) => item.id));
  }
  const sellers = new Set(chosen.map((item) => item.seller));
  if (sellers.size > 1) {
    return fail('mixed-seller', '판매업체가 다르거나 일부만 확인된 품목은 한 배송비로 묶을 수 없습니다.', chosen.map((item) => item.id));
  }
  if (chosen.length > 1 && chosen[0].seller === null) {
    return fail('seller-unknown', '판매업체를 모르는 품목은 하나씩만 배송비를 입력할 수 있습니다.', chosen.map((item) => item.id));
  }

  const group: ShippingGroup = {
    id, shop: chosen[0].shop, seller: chosen[0].seller, itemIds: [...input.itemIds],
    displayedFee: null, freeShippingThreshold: null, expectedFee: null,
    confirmedFee: null, confirmedAt: null, budgetId: null,
  };
  return {
    ok: true,
    group,
    groups: [...groups, group],
    items: items.map((item) => (seen.has(item.id) ? { ...item, shippingGroupId: id } : item)),
  };
}

/** 수동 그룹만 해제한다. 소속 품목(이후 분할된 행 포함)의 연결과 그 그룹의 확정 기록을 없앤다. */
export function removeManualShippingGroup(
  groups: readonly ShippingGroup[],
  items: readonly PurchaseItem[],
  confirmations: readonly ShippingConfirmation[],
  groupId: string,
): RemoveManualShippingGroupResult {
  const group = groups.find((g) => g.id === groupId);
  if (!group) return { ok: false, code: 'group-not-found', message: '배송 그룹을 찾을 수 없습니다.' };
  if (!isManualShippingGroup(group)) {
    return { ok: false, code: 'not-manual', message: '장바구니에서 읽은 배송 그룹은 해제할 수 없습니다.' };
  }
  return {
    ok: true,
    groups: groups.filter((g) => g.id !== groupId),
    items: items.map((item) => (item.shippingGroupId === groupId ? { ...item, shippingGroupId: null } : item)),
    confirmations: clearShippingConfirmation(confirmations, groupId),
  };
}

// ---- 장바구니 표시 배송비 자동 입력 ----
// 장바구니를 복사하면 배송비도 함께 읽히므로, 사용자가 따로 확정하지 않아도 표시된 배송비를 확정값으로 쓴다(사용자 요청).
// 가져온 묶음의 일부만 담았으면 표시 금액이 맞지 않을 수 있어 자동 확정하지 않는다(2026-11-25 결정).
// 저장하지 않고 매번 계산한다. 선택·수량·예산이 바뀌면 다시 계산되어 항상 현재 상태와 맞는다.
// 사용자가 직접 확정한 값이 우선하고, 사용자가 확정한 뒤 내용이 바뀐 그룹은 자동 값으로 덮지 않고 다시 확인을 요청한다.

export const CART_CONFIRMED_AT = 'cart-display';

export type CartShippingPendingReason =
  /** 장바구니에 배송비가 표시되지 않았거나 직접 만든 그룹이다. */
  | 'no-fee'
  /** 무료 조건이 있는데 품목 금액을 몰라 조건 충족 여부를 판단할 수 없다. */
  | 'amount-unknown'
  /** 가져온 묶음의 일부만 담겨 있어 표시 배송비를 사람이 확인해야 한다. */
  | 'partial-group'
  /** 유료 배송비가 여러 예산에 걸쳐 부담 예산을 정해야 한다. */
  | 'needs-budget'
  /** 사용자가 확정한 뒤 품목 선택·수량·예산이 바뀌었다. */
  | 'user-recheck'
  /** 배송 그룹도 무료 표시도 없는 품목이다. */
  | 'no-shipping-info';

export type CartShippingResult = {
  /** 사용자 확정 + 자동 확정. reviewShippingGroups·applyShippingConfirmations에 그대로 넣는다. */
  confirmations: ShippingConfirmation[];
  /** 그룹 없는 무료배송 품목의 shippingFeeConfirmed를 true로 바꾼 사본. 메시지 생성에 쓴다. */
  items: PurchaseItem[];
  /** 저장할 확정 기록. 입력으로 받은 사용자 확정 배열 그대로다(자동 확정은 저장하지 않는다). */
  userConfirmations: readonly ShippingConfirmation[];
  autoGroupIds: string[];
  autoFreeItemIds: string[];
  /** 사용자가 직접 입력·확인해야 하는 곳. groupId가 null이면 그룹 없는 품목이다. */
  pending: { groupId: string | null; itemIds: string[]; reason: CartShippingPendingReason }[];
};

function cartFee(group: ShippingGroup, selected: readonly PurchaseItem[]): { fee: Won } | { reason: 'no-fee' | 'amount-unknown' } {
  if (isManualShippingGroup(group)) return { reason: 'no-fee' };
  if (group.freeShippingThreshold !== null) {
    if (selected.some((item) => item.calculatedAmount === null)) return { reason: 'amount-unknown' };
    const sum = selected.reduce((total, item) => total + (item.calculatedAmount as number), 0);
    if (sum >= group.freeShippingThreshold) return { fee: 0 };
    // 조건 미충족 시 금액이 장바구니에 표시되지 않았으면(조건 충족 상태로 복사된 경우) 추측하지 않는다.
    return group.displayedFee === null ? { reason: 'no-fee' } : { fee: group.displayedFee };
  }
  const fee = group.expectedFee ?? group.displayedFee;
  return fee === null ? { reason: 'no-fee' } : { fee };
}

export function deriveCartShipping(
  groups: readonly ShippingGroup[],
  items: readonly PurchaseItem[],
  userConfirmations: readonly ShippingConfirmation[],
): CartShippingResult {
  const counted = countableItems(items);
  const confirmations: ShippingConfirmation[] = [...userConfirmations];
  const autoGroupIds: string[] = [];
  const pending: CartShippingResult['pending'] = [];

  for (const group of groups) {
    const m = membership(group, counted);
    if (m.selected.length === 0) continue;
    const ids = m.selected.map((item) => item.id);
    const user = latestConfirmation(userConfirmations, group.id);
    if (user) {
      if (user.basis !== m.basis) pending.push({ groupId: group.id, itemIds: ids, reason: 'user-recheck' });
      continue;
    }
    const decided = cartFee(group, m.selected);
    if ('reason' in decided) { pending.push({ groupId: group.id, itemIds: ids, reason: decided.reason }); continue; }
    if (m.partial) { pending.push({ groupId: group.id, itemIds: ids, reason: 'partial-group' }); continue; }
    if (decided.fee > 0 && budgetCount(m) > 1) { pending.push({ groupId: group.id, itemIds: ids, reason: 'needs-budget' }); continue; }
    confirmations.push({
      groupId: group.id, fee: decided.fee, budgetId: decided.fee > 0 ? m.budgetIds[0] ?? null : null,
      confirmedAt: CART_CONFIRMED_AT, basis: m.basis,
    });
    autoGroupIds.push(group.id);
  }

  // 그룹 없는 품목(소속 그룹이 사라진 품목 포함): 무료배송 표시면 무료로 확인, 아니면 입력이 필요하다.
  const groupIds = new Set(groups.map((group) => group.id));
  const autoFreeItemIds: string[] = [];
  const missing: string[] = [];
  for (const item of counted) {
    if (!item.selected || (item.shippingGroupId !== null && groupIds.has(item.shippingGroupId))) continue;
    if (item.shippingFeeConfirmed) continue;
    if (item.shippingGroupId === null && item.shippingType === 'free' && item.displayedShippingFee === 0) autoFreeItemIds.push(item.id);
    else missing.push(item.id);
  }
  if (missing.length > 0) pending.push({ groupId: null, itemIds: missing, reason: 'no-shipping-info' });
  const free = new Set(autoFreeItemIds);
  return {
    confirmations,
    items: items.map((item) => (free.has(item.id) ? { ...item, shippingFeeConfirmed: true } : item)),
    userConfirmations,
    autoGroupIds,
    autoFreeItemIds,
    pending,
  };
}
