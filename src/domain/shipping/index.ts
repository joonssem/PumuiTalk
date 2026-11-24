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
  return { members, selected, budgetIds, hasUnassignedBudget: selected.some((item) => item.budgetId === null), basis };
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
    const selection = m.selected.length === 0 ? 'none' : m.selected.length === m.members.length ? 'all' : 'partial';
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
