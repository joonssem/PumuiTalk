import { countableItems } from '../../../domain/budget/index.ts';
import { isManualShippingGroup, listShippingPending, reviewShippingGroups } from '../../../domain/shipping/index.ts';
import type { ShippingConfirmation, ShippingDeferral, ShippingPendingReason } from '../../../domain/shipping/index.ts';
import type { PurchaseItem, ShippingGroup, Shop } from '../../../parsers/types.ts';
import { sameSellerUngrouped } from '../inline/inline-state.ts';
import { budgetCandidates } from './shipping-validation.ts';

/** 확인 전 · 담당자에게 맡김 · 담는 사람이 확인함. */
export type ShippingCardStatus = 'pending' | 'deferred' | 'confirmed';

/** 배송비를 확인하는 단위 하나. 가져온 묶음(group), 판매업체별 무료배송(free), 배송 정보 없는 품목(none). */
export type ShippingCard = {
  key: string;
  kind: 'group' | 'free' | 'none';
  shop: Shop;
  seller: string | null;
  groupId: string | null;
  manual: boolean;
  itemIds: string[];
  itemNames: string[];
  itemStates: Record<string, ShippingCardStatus>;
  status: ShippingCardStatus;
  /** 확인 전인 이유. 확인 전이 아니면 null. */
  reason: ShippingPendingReason | null;
  suggestedFee: number | null;
  // 근거
  displayedFee: number | null;
  expectedFee: number | null;
  threshold: number | null;
  /** 품목에 무료배송 표시가 있다. 직접 입력 그룹의 근거로 쓴다. */
  itemsShowFree: boolean;
  bundleSize: number;
  includedCount: number;
  itemsTotal: number;
  unknownAmounts: number;
  /** 메시지에 배송비 값이 실리는지. 없으면 '미확인'으로 나간다. */
  messageHasValue: boolean;
  confirmedFee: number | null;
  confirmedBudgetName: string | null;
  budgets: { id: string; name: string }[];
  requireBudget: boolean;
  /** 맡기거나 되돌릴 대상 키(그룹 id 또는 품목 id). */
  pendingKeys: string[];
  deferredKeys: string[];
  /** 무료배송 카드에서 확인을 마친 품목. */
  confirmedItemIds: string[];
  /** 직접 입력 그룹을 만들 수 있는지(분할 행·사라진 그룹의 품목은 불가). */
  canCreate: boolean;
  /** 같은 업체 묶음 입력 후보. */
  peerIds: string[];
};

const isFreeItem = (item: PurchaseItem) => item.shippingType === 'free' && item.displayedShippingFee === 0;

/** 선택한 품목의 배송비를 확인 단위별 카드로 만든다. 아무것도 확정하지 않는다. */
export function buildShippingCards(
  items: readonly PurchaseItem[],
  groups: readonly ShippingGroup[],
  confirmations: readonly ShippingConfirmation[],
  deferrals: readonly ShippingDeferral[],
): ShippingCard[] {
  const counted = countableItems(items);
  const selected = counted.filter(item => item.selected);
  const pending = new Map(listShippingPending(groups, items, confirmations, deferrals).map(entry => [entry.key, entry]));
  const reviews = new Map(reviewShippingGroups(groups, items, confirmations).groups.map(entry => [entry.groupId, entry]));
  const groupById = new Map(groups.map(group => [group.id, group]));

  const buckets = new Map<string, { group?: ShippingGroup; free: boolean; members: PurchaseItem[] }>();
  for (const item of selected) {
    const group = item.shippingGroupId === null ? undefined : groupById.get(item.shippingGroupId);
    const free = !group && item.shippingGroupId === null && isFreeItem(item);
    // 그룹 없는 품목은 확인 대상이거나 무료배송 확인을 마친 경우만 카드로 낸다.
    if (!group && !free && !pending.has(item.id)) continue;
    const key = group ? group.id : !free ? item.id
      : item.seller === null ? `free:${item.id}` : `free:${JSON.stringify([item.shop, item.seller])}`;
    const bucket = buckets.get(key) ?? { group, free, members: [] };
    bucket.members.push(item);
    buckets.set(key, bucket);
  }

  return [...buckets].map(([key, { group, free, members }]): ShippingCard => {
    const first = members[0];
    const itemIds = members.map(item => item.id);
    const itemKeys = group ? [group.id] : itemIds;
    const entries = itemKeys.flatMap(entryKey => pending.get(entryKey) ?? []);
    const pendingKeys = entries.filter(entry => !entry.deferred).map(entry => entry.key);
    const deferredKeys = entries.filter(entry => entry.deferred).map(entry => entry.key);
    const status: ShippingCardStatus = pendingKeys.length ? 'pending' : deferredKeys.length ? 'deferred' : 'confirmed';
    const itemStates = Object.fromEntries(itemIds.map(id => {
      const entry = pending.get(group ? group.id : id);
      return [id, !entry ? 'confirmed' : entry.deferred ? 'deferred' : 'pending'] as const;
    }));
    const entry = entries.find(candidate => !candidate.deferred) ?? entries[0];
    const review = group ? reviews.get(group.id) : undefined;
    const budgets = group ? budgetCandidates(group, items) : [];
    const unassigned = members.some(item => item.budgetId === null);
    // 분할 행은 원본 품목이 담긴 것으로 본다.
    const included = new Set(members.flatMap(item => item.parentItemId === null ? [item.id] : [item.id, item.parentItemId]));
    return {
      key,
      kind: group ? 'group' : free ? 'free' : 'none',
      shop: group?.shop ?? first.shop,
      seller: group ? group.seller : first.seller,
      groupId: group?.id ?? null,
      manual: group !== undefined && isManualShippingGroup(group),
      itemIds,
      itemNames: [...new Set(members.map(item => item.productName))],
      itemStates,
      status,
      reason: status === 'pending' ? entry.reason : null,
      suggestedFee: entry?.suggestedFee ?? null,
      displayedFee: group ? group.displayedFee : first.shippingType === 'free' ? 0 : first.displayedShippingFee,
      expectedFee: group?.expectedFee ?? null,
      threshold: group ? group.freeShippingThreshold : first.freeShippingThreshold,
      itemsShowFree: members.every(isFreeItem),
      bundleSize: group ? group.itemIds.length : members.length,
      includedCount: group ? group.itemIds.filter(id => included.has(id)).length : members.length,
      itemsTotal: members.reduce((sum, item) => sum + (item.calculatedAmount ?? 0), 0),
      unknownAmounts: members.filter(item => item.calculatedAmount === null).length,
      messageHasValue: group ? group.displayedFee !== null : free || first.displayedShippingFee !== null,
      confirmedFee: group ? review?.confirmedFee ?? null : status === 'confirmed' ? 0 : null,
      confirmedBudgetName: review?.confirmedBudgetId
        ? budgets.find(budget => budget.id === review.confirmedBudgetId)?.name ?? review.confirmedBudgetId : null,
      budgets,
      requireBudget: budgets.length > 1 || (budgets.length === 1 && unassigned),
      pendingKeys,
      deferredKeys,
      confirmedItemIds: free ? itemIds.filter(id => itemStates[id] === 'confirmed') : [],
      canCreate: members.every(item => item.parentItemId === null && item.shippingGroupId === null),
      peerIds: !group && !free ? sameSellerUngrouped(items, first).map(item => item.id) : [],
    };
  });
}
